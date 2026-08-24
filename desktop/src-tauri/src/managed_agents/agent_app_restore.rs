//! Restore and self-heal agent App surfaces on Desktop launch.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::app_state::AppState;
use crate::managed_agents::agent_app_static::{
    probe_loopback_url, start_agent_app_static_server_on_port,
};
use crate::managed_agents::agent_app_tunnel_verify::verify_tunnel_serves_local_origin;
use crate::managed_agents::{
    load_managed_agents, save_managed_agents, AgentAppConfig, AgentAppMode, BackendKind,
    ManagedAgentRecord,
};

const TUNNEL_REGISTER_URL: &str = "https://atlas.aviz.co.il/api/tunnel/register";
const HEAL_INTERVAL_SECS: u64 = 45;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentAppRestoreReport {
    pub attempted: u32,
    pub restored: u32,
    pub failed: Vec<AgentAppRestoreFailure>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentAppRestoreFailure {
    pub pubkey: String,
    pub reason: String,
}

/// Restore local App services and tunnels for all managed agents with config.
pub async fn restore_agent_apps_on_launch(
    app: &AppHandle,
    shutdown_started: &AtomicBool,
) -> Result<AgentAppRestoreReport, String> {
    if shutdown_started.load(Ordering::SeqCst) {
        return Ok(AgentAppRestoreReport {
            attempted: 0,
            restored: 0,
            failed: Vec::new(),
        });
    }
    let state = app.state::<AppState>();
    let connector_status = state.agent_app_tunnel_connector.ensure_running();
    if !connector_status.running && connector_status.token_present {
        eprintln!(
            "buzz-desktop: agent App tunnel connector not running: {:?}",
            connector_status.last_error
        );
    }

    let candidates = {
        let _guard = state
            .managed_agents_store_lock
            .lock()
            .map_err(|e| e.to_string())?;
        let records = load_managed_agents(app)?;
        records
            .into_iter()
            .filter(|r| r.backend == BackendKind::Local)
            .filter_map(|r| {
                resolve_agent_app_config(&r).map(|cfg| (r.pubkey.clone(), cfg))
            })
            .collect::<Vec<_>>()
    };

    let mut report = AgentAppRestoreReport {
        attempted: candidates.len() as u32,
        restored: 0,
        failed: Vec::new(),
    };

    for (pubkey, mut cfg) in candidates {
        if shutdown_started.load(Ordering::SeqCst) {
            break;
        }
        match restore_one_agent_app(app, &state, &pubkey, &mut cfg).await {
            Ok(()) => report.restored += 1,
            Err(reason) => report.failed.push(AgentAppRestoreFailure { pubkey, reason }),
        }
    }

    spawn_agent_app_heal_loop(app.clone());
    Ok(report)
}

fn resolve_agent_app_config(record: &ManagedAgentRecord) -> Option<AgentAppConfig> {
    if let Some(cfg) = record.agent_app.clone() {
        if cfg.mode != AgentAppMode::None {
            return Some(cfg);
        }
    }
    AgentAppConfig::from_env_vars(&record.env_vars, &record.name)
}

async fn restore_one_agent_app(
    app: &AppHandle,
    state: &AppState,
    pubkey: &str,
    cfg: &mut AgentAppConfig,
) -> Result<(), String> {
    match cfg.mode {
        AgentAppMode::LocalPath => {
            let path = cfg
                .local_path
                .as_deref()
                .ok_or_else(|| "local_path missing for path mode".to_string())?;
            let port = cfg.local_port.unwrap_or(49_152);
            let started = start_agent_app_static_server_on_port(app, state, path, port)?;
            cfg.local_url = Some(started.local_url.clone());
            cfg.local_port = Some(port);
            state
                .agent_app_static_servers
                .bind_to_pubkey(pubkey, started.child)?;
        }
        AgentAppMode::Localhost => {
            let local_url = cfg
                .local_url
                .as_deref()
                .ok_or_else(|| "local_url missing for localhost mode".to_string())?;
            if !probe_loopback_url(local_url).await {
                return Err(format!(
                    "loopback origin is not reachable at {local_url}"
                ));
            }
        }
        AgentAppMode::PublicUrl => return Ok(()),
        AgentAppMode::None => return Ok(()),
    }

    if cfg.needs_tunnel() {
        let local_url = cfg
            .local_url
            .as_deref()
            .ok_or_else(|| "local_url missing for tunnel registration".to_string())?;
        if !probe_loopback_url(local_url).await {
            return Err(format!("loopback origin is not reachable at {local_url}"));
        }
        let hostname = cfg.tunnel_hostname.clone().unwrap_or_else(|| {
            intended_tunnel_hostname(&cfg.title)
        });
        let tunnel_url = register_tunnel_hostname(state, &hostname, local_url, &cfg.title).await?;
        cfg.tunnel_url = Some(tunnel_url);
    }

    persist_agent_app_config(app, state, pubkey, cfg)?;
    Ok(())
}

fn intended_tunnel_hostname(title: &str) -> String {
    let slug = title
        .trim()
        .to_lowercase()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() {
                c
            } else {
                '-'
            }
        })
        .collect::<String>()
        .trim_matches('-')
        .chars()
        .take(48)
        .collect::<String>();
    let slug = if slug.is_empty() { "agent-app" } else { slug.as_str() };
    format!("https://buzz-app-{slug}.aviz.co.il")
}

async fn register_tunnel_hostname(
    state: &AppState,
    hostname: &str,
    local_url: &str,
    agent_name: &str,
) -> Result<String, String> {
    let body = serde_json::json!({
        "hostname": hostname,
        "localUrl": local_url,
        "agentName": agent_name,
    });
    let response = state
        .http_client
        .post(TUNNEL_REGISTER_URL)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("tunnel register request failed: {e}"))?;
    let status = response.status();
    let payload: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("tunnel register response parse failed: {e}"))?;
    if !status.is_success() {
        let error = payload
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("unknown error");
        return Err(format!("tunnel register returned {status}: {error}"));
    }
    let tunnel_url = payload
        .get("tunnelUrl")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "tunnel register response missing tunnelUrl".to_string())?
        .to_string();
    verify_tunnel_serves_local_origin(&state.http_client, local_url, &tunnel_url)
        .await
        .map_err(|e| format!("registrar reported success but tunnel verification failed: {e}"))?;
    Ok(tunnel_url)
}

fn persist_agent_app_config(
    app: &AppHandle,
    state: &AppState,
    pubkey: &str,
    cfg: &AgentAppConfig,
) -> Result<(), String> {
    let _guard = state
        .managed_agents_store_lock
        .lock()
        .map_err(|e| e.to_string())?;
    let mut records = load_managed_agents(app)?;
    let record = records
        .iter_mut()
        .find(|r| r.pubkey == pubkey)
        .ok_or_else(|| format!("agent {pubkey} not found"))?;
    record.agent_app = Some(cfg.clone());
    cfg.apply_env_vars(&mut record.env_vars);
    record.updated_at = crate::util::now_iso();
    save_managed_agents(app, &records)
}

fn spawn_agent_app_heal_loop(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            let state = app.state::<AppState>();
            if state.shutdown_started.load(Ordering::SeqCst) {
                break;
            }
            tokio::time::sleep(Duration::from_secs(HEAL_INTERVAL_SECS)).await;
            if state.shutdown_started.load(Ordering::SeqCst) {
                break;
            }
            if let Err(error) = heal_agent_apps_once(&app).await {
                eprintln!("buzz-desktop: agent App heal pass failed: {error}");
            }
        }
    });
}

async fn heal_agent_apps_once(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    if state.shutdown_started.load(Ordering::SeqCst) {
        return Ok(());
    }
    state.agent_app_tunnel_connector.ensure_running();
    let candidates = {
        let _guard = state
            .managed_agents_store_lock
            .lock()
            .map_err(|e| e.to_string())?;
        let records = load_managed_agents(app)?;
        records
            .into_iter()
            .filter(|r| r.backend == BackendKind::Local)
            .filter_map(|r| {
                resolve_agent_app_config(&r).and_then(|cfg| {
                    if cfg.mode == AgentAppMode::LocalPath || cfg.mode == AgentAppMode::Localhost {
                        Some((r.pubkey.clone(), cfg))
                    } else {
                        None
                    }
                })
            })
            .collect::<Vec<_>>()
    };

    for (pubkey, mut cfg) in candidates {
        let needs_service = cfg.mode == AgentAppMode::LocalPath
            && !state.agent_app_static_servers.is_running_for_pubkey(&pubkey);
        let local_url = cfg.local_url.clone();
        let local_down = match local_url.as_deref() {
            Some(url) => !probe_loopback_url(url).await,
            None => true,
        };
        if needs_service || local_down {
            let _ = restore_one_agent_app(app, &state, &pubkey, &mut cfg).await;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn intended_tunnel_hostname_slugifies() {
        assert_eq!(
            intended_tunnel_hostname("Luf App 1542"),
            "https://buzz-app-luf-app-1542.aviz.co.il"
        );
    }
}
