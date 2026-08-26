//! Keep auto-start agents alive even when they are added after the DMG is open.
//!
//! Launch restore only runs once. A new local agent written to the store while
//! the app is already running used to stay untracked; the periodic sweep then
//! killed its process mid-thread. Start those agents when the store changes,
//! and never sweep a harness whose pubkey is still in the store.

use std::collections::HashSet;

use super::{BackendKind, ManagedAgentRecord};

/// Pubkeys the running DMG must start even if they were added after launch.
///
/// Skips empty / invalid keys, non-local backends, and agents the user did not
/// mark `start_on_app_launch`. Live pubkeys are compared lowercase.
pub(crate) fn untracked_autostart_pubkeys(
    records: &[ManagedAgentRecord],
    live_pubkeys: &HashSet<String>,
) -> Vec<String> {
    records
        .iter()
        .filter(|record| record.start_on_app_launch)
        .filter(|record| record.backend == BackendKind::Local)
        .map(|record| record.pubkey.to_ascii_lowercase())
        .filter(|pubkey| pubkey.len() == 64 && pubkey.bytes().all(|byte| byte.is_ascii_hexdigit()))
        .filter(|pubkey| !live_pubkeys.contains(pubkey))
        .collect()
}

/// Valid hex pubkeys currently in the local managed-agent store.
pub(crate) fn store_owned_pubkeys(records: &[ManagedAgentRecord]) -> HashSet<String> {
    records
        .iter()
        .map(|record| record.pubkey.to_ascii_lowercase())
        .filter(|pubkey| pubkey.len() == 64 && pubkey.bytes().all(|byte| byte.is_ascii_hexdigit()))
        .collect()
}

/// True when a running harness belongs to a store identity we must not sweep.
pub(crate) fn protect_store_owned_process(
    store_pubkeys: &HashSet<String>,
    process_pubkey: Option<&str>,
) -> bool {
    process_pubkey.is_some_and(|pubkey| store_pubkeys.contains(&pubkey.to_ascii_lowercase()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::managed_agents::types::RespondTo;
    use crate::managed_agents::ManagedAgentRecord;

    fn record(pubkey: &str, autostart: bool, local: bool) -> ManagedAgentRecord {
        ManagedAgentRecord {
            pubkey: pubkey.to_string(),
            name: "n".into(),
            persona_id: None,
            private_key_nsec: String::new(),
            auth_tag: None,
            relay_url: String::new(),
            avatar_url: None,
            acp_command: "buzz-acp".into(),
            agent_command: String::new(),
            agent_command_override: None,
            agent_args: vec![],
            mcp_command: String::new(),
            turn_timeout_seconds: 320,
            idle_timeout_seconds: None,
            max_turn_duration_seconds: None,
            parallelism: 1,
            system_prompt: None,
            model: None,
            provider: None,
            persona_source_version: None,
            env_vars: std::collections::BTreeMap::new(),
            start_on_app_launch: autostart,
            auto_restart_on_config_change: true,
            runtime_pid: None,
            backend: if local {
                BackendKind::Local
            } else {
                BackendKind::Provider {
                    id: "remote".into(),
                    config: serde_json::json!({}),
                }
            },
            backend_agent_id: None,
            provider_policy_pending: false,
            provider_binary_path: None,
            team_id: None,
            persona_team_dir: None,
            persona_name_in_team: None,
            created_at: "now".into(),
            updated_at: "now".into(),
            last_started_at: None,
            last_stopped_at: None,
            last_exit_code: None,
            last_error: None,
            last_error_code: None,
            respond_to: RespondTo::Anyone,
            respond_to_allowlist: vec![],
            display_name: None,
            slug: None,
            runtime: None,
            name_pool: vec![],
            is_builtin: false,
            is_active: true,
            shared: false,
            source_team: None,
            source_team_persona_slug: None,
            catalog_source: None,
            definition_respond_to: None,
            definition_respond_to_allowlist: vec![],
            definition_parallelism: None,
            relay_mesh: None,
            agent_app: None,
            effort_level: None,
        }
    }

    #[test]
    fn picks_new_autostart_agent_not_yet_tracked() {
        let pk = "ab".repeat(32);
        let records = vec![record(&pk, true, true)];
        let live = HashSet::new();
        assert_eq!(untracked_autostart_pubkeys(&records, &live), vec![pk]);
    }

    #[test]
    fn skips_already_live_and_non_autostart() {
        let live_pk = "cd".repeat(32);
        let manual_pk = "ef".repeat(32);
        let records = vec![
            record(&live_pk, true, true),
            record(&manual_pk, false, true),
        ];
        let live = HashSet::from([live_pk]);
        assert!(untracked_autostart_pubkeys(&records, &live).is_empty());
    }

    #[test]
    fn skips_empty_pubkey_definition_rows() {
        let records = vec![record("", true, true)];
        assert!(untracked_autostart_pubkeys(&records, &HashSet::new()).is_empty());
    }

    #[test]
    fn store_owned_process_is_protected() {
        let pk = "ab".repeat(32);
        let store = HashSet::from([pk.clone()]);
        assert!(protect_store_owned_process(&store, Some(&pk)));
        assert!(!protect_store_owned_process(&store, Some(&"cd".repeat(32))));
        assert!(!protect_store_owned_process(&store, None));
    }

    #[test]
    fn store_owned_pubkeys_skips_empty_definition_rows() {
        let pk = "ab".repeat(32);
        let records = vec![record(&pk, true, true), record("", true, true)];
        let owned = store_owned_pubkeys(&records);
        assert_eq!(owned.len(), 1);
        assert!(owned.contains(&pk));
    }
}
