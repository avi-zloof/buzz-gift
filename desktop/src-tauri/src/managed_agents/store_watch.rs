//! Watch the on-disk agent store so an already-open DMG refreshes when
//! something other than a Tauri command writes `managed-agents.json`.
//!
//! Eitan Builder / host provisioners have historically written the store
//! behind the running app. Without this watch, React Query keeps the
//! pre-write Agents list and the user sees nothing. `write_agent_store`
//! still emits immediately for in-process saves; this poll covers the
//! out-of-process path.

use std::time::Duration;

use tauri::{AppHandle, Emitter};

use super::storage::{append_ui_refresh_receipt, managed_agents_store_path};

const POLL_MS: u64 = 750;

/// Start a background mtime poll on `managed-agents.json`.
///
/// The first observation only records mtime. Later changes emit
/// `agents-data-changed` so `useAgentsDataRefresh` invalidates the Agents
/// list. Recovery-mode callers should not start this.
pub fn spawn_managed_agents_store_watch(app: &AppHandle) {
    let Ok(path) = managed_agents_store_path(app) else {
        eprintln!("buzz-desktop: agent store watch skipped (path unresolved)");
        return;
    };
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut last = std::fs::metadata(&path)
            .and_then(|meta| meta.modified())
            .ok();
        loop {
            tokio::time::sleep(Duration::from_millis(POLL_MS)).await;
            let current = std::fs::metadata(&path)
                .and_then(|meta| meta.modified())
                .ok();
            if current.is_some() && current != last {
                last = current;
                let _ = handle.emit("agents-data-changed", ());
                let _ = append_ui_refresh_receipt(&handle, "store_watch");
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::POLL_MS;

    #[test]
    fn store_watch_poll_is_sub_second() {
        assert!(POLL_MS > 0 && POLL_MS < 2_000);
    }
}
