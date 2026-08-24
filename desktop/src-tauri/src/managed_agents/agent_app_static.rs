//! Loopback static servers for agent App tabs (path 2 — file/directory on disk).

use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::net::TcpListener;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::app_state::AppState;
use crate::managed_agents::{
    buzz_managed_node_bin_path, discovery::resolve_command, managed_node_paths,
};

const SERVE_SCRIPT: &str = include_str!("../../../scripts/serve-agent-app-static.mjs");

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartAgentAppStaticServerResult {
    pub server_id: String,
    pub local_url: String,
}

struct PendingStaticServer {
    child: Child,
    local_url: String,
}

struct BoundStaticServer {
    child: Child,
    local_url: String,
    local_path: Option<String>,
    local_port: u16,
}

pub struct AgentAppStaticServers {
    pending: Mutex<HashMap<String, PendingStaticServer>>,
    by_pubkey: Mutex<HashMap<String, BoundStaticServer>>,
}

impl AgentAppStaticServers {
    pub fn new() -> Self {
        Self {
            pending: Mutex::new(HashMap::new()),
            by_pubkey: Mutex::new(HashMap::new()),
        }
    }

    pub fn stop_all(&self) {
        if let Ok(mut pending) = self.pending.lock() {
            for (_, server) in pending.drain() {
                stop_child(server.child);
            }
        }
        if let Ok(mut by_pubkey) = self.by_pubkey.lock() {
            for (_, server) in by_pubkey.drain() {
                stop_child(server.child);
            }
        }
    }

    pub fn is_running_for_pubkey(&self, pubkey: &str) -> bool {
        let key = pubkey.trim().to_lowercase();
        let Ok(mut by_pubkey) = self.by_pubkey.lock() else {
            return false;
        };
        let Some(server) = by_pubkey.get_mut(&key) else {
            return false;
        };
        if server.child.try_wait().ok().flatten().is_some() {
            by_pubkey.remove(&key);
            return false;
        }
        true
    }

    pub fn bind_to_pubkey(&self, agent_pubkey: &str, child: Child) -> Result<(), String> {
        let pubkey = agent_pubkey.trim().to_lowercase();
        if pubkey.len() != 64 || !pubkey.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err("invalid agent pubkey".to_string());
        }
        self.by_pubkey
            .lock()
            .map_err(|e| e.to_string())?
            .insert(
                pubkey,
                BoundStaticServer {
                    child,
                    local_url: String::new(),
                    local_path: None,
                    local_port: 0,
                },
            );
        Ok(())
    }
}

fn stop_child(mut child: Child) {
    let _ = child.kill();
    let _ = child.wait();
}

fn expand_home(path: &str) -> PathBuf {
    if path == "~" {
        return dirs::home_dir().unwrap_or_else(|| PathBuf::from(path));
    }
    if let Some(rest) = path.strip_prefix("~/") {
        if let Some(home) = dirs::home_dir() {
            return home.join(rest);
        }
    }
    PathBuf::from(path)
}

fn validate_app_static_path(path: &str) -> Result<(PathBuf, bool), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("App path is required.".to_string());
    }
    let expanded = expand_home(trimmed);
    let canonical =
        fs::canonicalize(&expanded).map_err(|_| format!("App path does not exist: {}", trimmed))?;
    let meta =
        fs::metadata(&canonical).map_err(|_| format!("App path is not readable: {}", trimmed))?;
    if meta.is_file() {
        return Ok((canonical, true));
    }
    if meta.is_dir() {
        let index = canonical.join("index.html");
        if !index.is_file() {
            return Err(format!("App directory has no index.html: {}", trimmed));
        }
        return Ok((canonical, false));
    }
    Err(format!("App path is not a file or directory: {}", trimmed))
}

fn find_loopback_port() -> Result<u16, String> {
    find_loopback_port_from(49_152)
}

fn find_loopback_port_from(start: u16) -> Result<u16, String> {
    let end = start.saturating_add(100).min(49_252);
    for port in start..=end {
        if TcpListener::bind(("127.0.0.1", port)).is_ok() {
            return Ok(port);
        }
    }
    for port in 49_152..start {
        if TcpListener::bind(("127.0.0.1", port)).is_ok() {
            return Ok(port);
        }
    }
    Err("No free loopback port is available for the agent App server.".to_string())
}

fn spawn_static_server_child(
    app: &AppHandle,
    port: u16,
    canonical: &std::path::Path,
) -> Result<Child, String> {
    let script_path = serve_script_path(app)?;
    let node = resolve_node_executable()?;
    let mut child = Command::new(&node)
        .arg(&script_path)
        .arg(port.to_string())
        .arg(canonical.as_os_str())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("could not start agent App static server: {e}"))?;
    std::thread::sleep(std::time::Duration::from_millis(80));
    if let Ok(Some(status)) = child.try_wait() {
        return Err(format!(
            "agent App static server exited immediately (status {:?})",
            status.code()
        ));
    }
    Ok(child)
}

pub struct StartedAgentAppStaticServer {
    pub child: Child,
    pub local_url: String,
    pub local_port: u16,
}

pub fn start_agent_app_static_server_on_port(
    app: &AppHandle,
    state: &AppState,
    path: &str,
    preferred_port: u16,
) -> Result<StartedAgentAppStaticServer, String> {
    let (canonical, _) = validate_app_static_path(path)?;
    let port = if TcpListener::bind(("127.0.0.1", preferred_port)).is_ok() {
        preferred_port
    } else {
        find_loopback_port_from(preferred_port)?
    };
    let child = spawn_static_server_child(app, port, &canonical)?;
    let local_url = format!("http://127.0.0.1:{port}/");
    Ok(StartedAgentAppStaticServer {
        child,
        local_url,
        local_port: port,
    })
}

pub async fn probe_loopback_url(url: &str) -> bool {
    let client = match reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(2))
        .build()
    {
        Ok(client) => client,
        Err(_) => return false,
    };
    client
        .get(url)
        .send()
        .await
        .map(|r| r.status().is_success())
        .unwrap_or(false)
}

fn serve_script_path(app: &AppHandle) -> Result<PathBuf, String> {
    let cache_dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("could not resolve app cache dir: {e}"))?;
    let script_path = cache_dir.join("serve-agent-app-static.mjs");
    if script_path.is_file() {
        return Ok(script_path);
    }
    fs::create_dir_all(&cache_dir).map_err(|e| format!("could not create app cache dir: {e}"))?;
    let mut file = fs::File::create(&script_path)
        .map_err(|e| format!("could not write static server script: {e}"))?;
    file.write_all(SERVE_SCRIPT.as_bytes())
        .map_err(|e| format!("could not write static server script: {e}"))?;
    Ok(script_path)
}

fn resolve_node_executable() -> Result<PathBuf, String> {
    if let Some(path) = buzz_managed_node_bin_path() {
        if path.is_file() {
            return Ok(path);
        }
    }
    if let Some(path) = resolve_command("node") {
        return Ok(path);
    }
    if let Some(path) = managed_node_paths::buzz_managed_command_path("node", "node") {
        if path.is_file() {
            return Ok(path);
        }
    }
    Err(
        "Node.js is required to serve a local App from disk. Install Node or let Buzz install its managed runtime."
            .to_string(),
    )
}

pub fn start_agent_app_static_server(
    app: &AppHandle,
    state: &AppState,
    path: String,
) -> Result<StartAgentAppStaticServerResult, String> {
    let started = start_agent_app_static_server_on_port(app, state, &path, 49_152)?;
    let server_id = uuid::Uuid::new_v4().to_string();
    state
        .agent_app_static_servers
        .pending
        .lock()
        .map_err(|e| e.to_string())?
        .insert(
            server_id.clone(),
            PendingStaticServer {
                child: started.child,
                local_url: started.local_url.clone(),
            },
        );
    Ok(StartAgentAppStaticServerResult {
        server_id,
        local_url: started.local_url,
    })
}

pub fn bind_agent_app_static_server(
    state: &AppState,
    server_id: String,
    agent_pubkey: String,
) -> Result<(), String> {
    let pubkey = agent_pubkey.trim().to_lowercase();
    if pubkey.len() != 64 || !pubkey.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("invalid agent pubkey".to_string());
    }
    let server = state
        .agent_app_static_servers
        .pending
        .lock()
        .map_err(|e| e.to_string())?
        .remove(&server_id)
        .ok_or_else(|| format!("agent App static server {server_id} not found"))?;
    state
        .agent_app_static_servers
        .by_pubkey
        .lock()
        .map_err(|e| e.to_string())?
        .insert(
            pubkey,
            BoundStaticServer {
                child: server.child,
                local_url: server.local_url,
                local_path: None,
                local_port: 0,
            },
        );
    Ok(())
}

pub fn stop_agent_app_static_server(
    state: &AppState,
    server_id: Option<String>,
    agent_pubkey: Option<String>,
) -> Result<(), String> {
    if let Some(id) = server_id {
        let server = state
            .agent_app_static_servers
            .pending
            .lock()
            .map_err(|e| e.to_string())?
            .remove(&id);
        if let Some(server) = server {
            stop_child(server.child);
            return Ok(());
        }
    }
    if let Some(pubkey) = agent_pubkey {
        let key = pubkey.trim().to_lowercase();
        let server = state
            .agent_app_static_servers
            .by_pubkey
            .lock()
            .map_err(|e| e.to_string())?
            .remove(&key);
        if let Some(server) = server {
            stop_child(server.child);
            return Ok(());
        }
    }
    Err("agent App static server not found".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_rejects_missing_path() {
        let err = validate_app_static_path("").unwrap_err();
        assert!(err.contains("required"));
    }

    #[test]
    fn validate_rejects_missing_file() {
        let err =
            validate_app_static_path("/tmp/definitely-not-a-buzz-agent-app-path-xyz").unwrap_err();
        assert!(err.contains("does not exist"));
    }

    #[test]
    fn validate_accepts_file() {
        let dir = std::env::temp_dir().join(format!(
            "buzz-agent-app-static-test-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("page.html");
        std::fs::write(&file, "<html></html>").unwrap();
        let (path, is_file) = validate_app_static_path(file.to_str().unwrap()).unwrap();
        assert!(is_file);
        assert!(path.is_file());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn validate_rejects_directory_without_index() {
        let dir = std::env::temp_dir().join(format!(
            "buzz-agent-app-static-test-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let err = validate_app_static_path(dir.to_str().unwrap()).unwrap_err();
        assert!(err.contains("index.html"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn validate_accepts_directory_with_index() {
        let dir = std::env::temp_dir().join(format!(
            "buzz-agent-app-static-test-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("index.html"), "<html></html>").unwrap();
        let (path, is_file) = validate_app_static_path(dir.to_str().unwrap()).unwrap();
        assert!(!is_file);
        assert!(path.is_dir());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
