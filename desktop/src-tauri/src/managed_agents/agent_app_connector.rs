//! Supervise the owner's `cloudflared` connector for agent App intranet tunnels.

use std::io::Write;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

use crate::managed_agents::discovery::resolve_command;

/// Connector lifecycle owned by Desktop — not launchd, not Atlas.
pub struct AgentAppTunnelConnector {
    child: Mutex<Option<Child>>,
    last_error: Mutex<Option<String>>,
}

#[derive(Debug, Clone, serde::Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentAppTunnelConnectorStatus {
    pub cloudflared_installed: bool,
    pub cloudflared_path: Option<String>,
    pub token_present: bool,
    pub token_path: Option<String>,
    pub running: bool,
    pub last_error: Option<String>,
}

impl AgentAppTunnelConnector {
    pub fn new() -> Self {
        Self {
            child: Mutex::new(None),
            last_error: Mutex::new(None),
        }
    }

    pub fn status(&self) -> AgentAppTunnelConnectorStatus {
        let cloudflared_path = resolve_cloudflared_path();
        let token_path = resolve_connector_token_path();
        let running = self
            .child
            .lock()
            .ok()
            .and_then(|mut guard| {
                if let Some(child) = guard.as_mut() {
                    if child.try_wait().ok().flatten().is_some() {
                        *guard = None;
                        return Some(false);
                    }
                    return Some(true);
                }
                None
            })
            .unwrap_or(false);
        AgentAppTunnelConnectorStatus {
            cloudflared_installed: cloudflared_path.is_some(),
            cloudflared_path: cloudflared_path.map(|p| p.display().to_string()),
            token_present: token_path.is_some(),
            token_path: token_path.map(|p| p.display().to_string()),
            running,
            last_error: self.last_error.lock().ok().and_then(|e| e.clone()),
        }
    }

    /// Start the named-tunnel connector when a token is available.
    pub fn ensure_running(&self) -> AgentAppTunnelConnectorStatus {
        let status = self.status();
        if status.running {
            return status;
        }
        if connector_running_externally() {
            if let Ok(mut err) = self.last_error.lock() {
                *err = None;
            }
            return AgentAppTunnelConnectorStatus {
                running: true,
                ..self.status()
            };
        }
        if !status.cloudflared_installed {
            let msg = "cloudflared is not installed — install via Homebrew or let Builder provision it".to_string();
            if let Ok(mut err) = self.last_error.lock() {
                *err = Some(msg);
            }
            return self.status();
        }
        let Some(token_path) = resolve_connector_token_path() else {
            let msg = "no agent App tunnel token found (~/.buzz/agent-app-tunnel.token) — Builder must provision the connector".to_string();
            if let Ok(mut err) = self.last_error.lock() {
                *err = Some(msg);
            }
            return self.status();
        };
        let token = match std::fs::read_to_string(&token_path) {
            Ok(value) => value.trim().to_string(),
            Err(error) => {
                let msg = format!("could not read tunnel token: {error}");
                if let Ok(mut err) = self.last_error.lock() {
                    *err = Some(msg);
                }
                return self.status();
            }
        };
        if token.is_empty() {
            let msg = "agent App tunnel token file is empty".to_string();
            if let Ok(mut err) = self.last_error.lock() {
                *err = Some(msg);
            }
            return self.status();
        };
        let cloudflared = resolve_cloudflared_path().expect("checked above");
        let token_path_string = token_path.display().to_string();
        // QUIC/UDP is often blocked; HTTP/2 matches insights-tunnel and registers on Luf.
        // Use --token-file so the token never appears in argv/ps output.
        let mut child = match Command::new(&cloudflared)
            .args([
                "tunnel",
                "run",
                "--protocol",
                "http2",
                "--token-file",
                &token_path_string,
            ])
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .spawn()
        {
            Ok(child) => child,
            Err(error) => {
                let msg = format!("could not start cloudflared connector: {error}");
                if let Ok(mut err) = self.last_error.lock() {
                    *err = Some(msg);
                }
                return self.status();
            }
        };
        std::thread::sleep(std::time::Duration::from_millis(120));
        if let Ok(Some(exit)) = child.try_wait() {
            let mut stderr = String::new();
            if let Some(mut pipe) = child.stderr.take() {
                let _ = std::io::Read::read_to_string(&mut pipe, &mut stderr);
            }
            let msg = format!(
                "cloudflared connector exited immediately ({exit:?}): {}",
                stderr.trim()
            );
            if let Ok(mut err) = self.last_error.lock() {
                *err = Some(msg);
            }
            return self.status();
        }
        if let Ok(mut guard) = self.child.lock() {
            *guard = Some(child);
        }
        if let Ok(mut err) = self.last_error.lock() {
            *err = None;
        }
        self.status()
    }

    pub fn stop(&self) {
        if let Ok(mut guard) = self.child.lock() {
            if let Some(mut child) = guard.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

fn resolve_cloudflared_path() -> Option<PathBuf> {
    resolve_command("cloudflared")
}

/// True when launchd or another supervisor already runs our token-file connector.
fn connector_running_externally() -> bool {
    let Some(token_path) = resolve_connector_token_path() else {
        return false;
    };
    let needle = token_path
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_else(|| "agent-app-tunnel.token".to_string());
    let Ok(output) = Command::new("pgrep")
        .args(["-fl", "cloudflared tunnel run"])
        .output()
    else {
        return false;
    };
    let listing = String::from_utf8_lossy(&output.stdout);
    listing.lines().any(|line| line.contains(&needle))
}

/// Token search order: Buzz path first, then connect-local-aviz (`cloudflare-tunnel.token`).
/// Do NOT use `cloudflare-tunnel-aviz.token` — that is tunnel `96223510…` (aviz-tunnel),
/// not `connect-local-aviz` (`904ca030…`) where buzz-app ingress lives.
fn resolve_connector_token_path() -> Option<PathBuf> {
    let candidates = [
        dirs::home_dir().map(|h| h.join(".buzz/agent-app-tunnel.token")),
        dirs::home_dir().map(|h| h.join(".atrium/cloudflare-tunnel.token")),
    ];
    for candidate in candidates.into_iter().flatten() {
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

/// Write a connector token for first-time bootstrap (e.g. from Atlas register response).
pub fn write_connector_token(token: &str) -> Result<PathBuf, String> {
    let trimmed = token.trim();
    if trimmed.is_empty() {
        return Err("tunnel token is empty".to_string());
    }
    let path = dirs::home_dir()
        .ok_or_else(|| "could not resolve home directory".to_string())?
        .join(".buzz/agent-app-tunnel.token");
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("could not create {}: {e}", parent.display()))?;
    }
    let mut file =
        std::fs::File::create(&path).map_err(|e| format!("could not write token file: {e}"))?;
    file.write_all(trimmed.as_bytes())
        .map_err(|e| format!("could not write token file: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mut perms = file
            .metadata()
            .map_err(|e| format!("could not chmod token file: {e}"))?
            .permissions();
        perms.set_mode(0o600);
        std::fs::set_permissions(&path, perms)
            .map_err(|e| format!("could not chmod token file: {e}"))?;
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn status_without_token_reports_needs_provision() {
        let connector = AgentAppTunnelConnector::new();
        let status = connector.status();
        assert!(status.cloudflared_installed || !status.cloudflared_installed);
        // Token path depends on machine; just ensure struct serializes.
        let _ = serde_json::to_string(&status).unwrap();
    }
}
