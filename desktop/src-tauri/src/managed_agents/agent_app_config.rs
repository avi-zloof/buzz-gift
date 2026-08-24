//! Durable agent App surface config (loopback origin + tunnel) on managed agents.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// How the agent's App origin is sourced on the owner's machine.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum AgentAppMode {
    #[default]
    None,
    /// Path 3 — public https URL, no local service.
    PublicUrl,
    /// Path 1 — user-supplied loopback origin (service already running).
    Localhost,
    /// Path 2 — file/directory served by Desktop's Node static server.
    LocalPath,
}

/// Persisted App config for restore and self-heal on the owner's Desktop.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentAppConfig {
    pub title: String,
    pub mode: AgentAppMode,
    /// Loopback origin after static-server start or user input (path 1/2).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_url: Option<String>,
    /// Absolute file or directory path (path 2 only).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_path: Option<String>,
    /// Pinned loopback port for path 2 — restored on relaunch when free.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_port: Option<u16>,
    /// Published https App URL (intranet tunnel or public).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tunnel_url: Option<String>,
    /// Intended intranet hostname for Atlas re-registration.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tunnel_hostname: Option<String>,
}

pub const ENV_AGENT_APP: &str = "BUZZ_AGENT_APP";
pub const ENV_AGENT_APP_TITLE: &str = "BUZZ_AGENT_APP_TITLE";
pub const ENV_AGENT_APP_LOCAL_URL: &str = "BUZZ_AGENT_APP_LOCAL_URL";
pub const ENV_AGENT_APP_LOCAL_PATH: &str = "BUZZ_AGENT_APP_LOCAL_PATH";
pub const ENV_AGENT_APP_LOCAL_PORT: &str = "BUZZ_AGENT_APP_LOCAL_PORT";
pub const ENV_AGENT_APP_TUNNEL_URL: &str = "BUZZ_AGENT_APP_TUNNEL_URL";

impl AgentAppConfig {
    /// Merge durable config into spawn env vars (last-wins over caller map).
    pub fn apply_env_vars(&self, env: &mut BTreeMap<String, String>) {
        env.insert(ENV_AGENT_APP.to_string(), "1".to_string());
        env.insert(ENV_AGENT_APP_TITLE.to_string(), self.title.clone());
        if let Some(url) = &self.local_url {
            env.insert(ENV_AGENT_APP_LOCAL_URL.to_string(), url.clone());
        }
        if let Some(path) = &self.local_path {
            env.insert(ENV_AGENT_APP_LOCAL_PATH.to_string(), path.clone());
        }
        if let Some(port) = self.local_port {
            env.insert(ENV_AGENT_APP_LOCAL_PORT.to_string(), port.to_string());
        }
        if let Some(url) = &self.tunnel_url {
            env.insert(ENV_AGENT_APP_TUNNEL_URL.to_string(), url.clone());
        }
    }

    /// Backfill durable config from legacy env-only records.
    pub fn from_env_vars(env: &BTreeMap<String, String>, fallback_title: &str) -> Option<Self> {
        let enabled = env
            .get(ENV_AGENT_APP)
            .map(|v| v.trim().eq_ignore_ascii_case("true") || v.trim() == "1")
            .unwrap_or(false);
        if !enabled {
            return None;
        }
        let title = env
            .get(ENV_AGENT_APP_TITLE)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| fallback_title.to_string());
        let local_url = env
            .get(ENV_AGENT_APP_LOCAL_URL)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let local_path = env
            .get(ENV_AGENT_APP_LOCAL_PATH)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let local_port = env
            .get(ENV_AGENT_APP_LOCAL_PORT)
            .and_then(|s| s.trim().parse().ok());
        let tunnel_url = env
            .get(ENV_AGENT_APP_TUNNEL_URL)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let mode = if local_path.is_some() {
            AgentAppMode::LocalPath
        } else if local_url.is_some() {
            AgentAppMode::Localhost
        } else if tunnel_url.is_some() {
            AgentAppMode::PublicUrl
        } else {
            AgentAppMode::None
        };
        Some(Self {
            title,
            mode,
            local_url,
            local_path,
            local_port,
            tunnel_url,
            tunnel_hostname: None,
        })
    }

    pub fn needs_local_service(&self) -> bool {
        matches!(
            self.mode,
            AgentAppMode::Localhost | AgentAppMode::LocalPath
        )
    }

    pub fn needs_tunnel(&self) -> bool {
        matches!(
            self.mode,
            AgentAppMode::Localhost | AgentAppMode::LocalPath
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn from_env_vars_path_mode() {
        let mut env = BTreeMap::new();
        env.insert(ENV_AGENT_APP.to_string(), "1".to_string());
        env.insert(ENV_AGENT_APP_TITLE.to_string(), "Demo".to_string());
        env.insert(
            ENV_AGENT_APP_LOCAL_PATH.to_string(),
            "/tmp/demo".to_string(),
        );
        env.insert(ENV_AGENT_APP_LOCAL_PORT.to_string(), "49152".to_string());
        env.insert(
            ENV_AGENT_APP_LOCAL_URL.to_string(),
            "http://127.0.0.1:49152/".to_string(),
        );
        env.insert(
            ENV_AGENT_APP_TUNNEL_URL.to_string(),
            "https://buzz-app-demo.aviz.co.il".to_string(),
        );
        let cfg = AgentAppConfig::from_env_vars(&env, "fallback").unwrap();
        assert_eq!(cfg.mode, AgentAppMode::LocalPath);
        assert_eq!(cfg.local_path.as_deref(), Some("/tmp/demo"));
        assert_eq!(cfg.local_port, Some(49152));
    }

    #[test]
    fn apply_env_vars_round_trip() {
        let cfg = AgentAppConfig {
            title: "T".to_string(),
            mode: AgentAppMode::LocalPath,
            local_url: Some("http://127.0.0.1:49152/".to_string()),
            local_path: Some("/tmp/x".to_string()),
            local_port: Some(49152),
            tunnel_url: Some("https://buzz-app-x.aviz.co.il".to_string()),
            tunnel_hostname: Some("https://buzz-app-x.aviz.co.il".to_string()),
        };
        let mut env = BTreeMap::new();
        cfg.apply_env_vars(&mut env);
        let parsed = AgentAppConfig::from_env_vars(&env, "x").unwrap();
        assert_eq!(parsed.local_path, cfg.local_path);
        assert_eq!(parsed.local_port, cfg.local_port);
        assert_eq!(parsed.tunnel_url, cfg.tunnel_url);
    }
}
