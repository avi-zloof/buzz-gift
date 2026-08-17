# INT-1326 tape

Plan ✓ → Cast{Dev} → Attempt1 ✓ → Gate (no live Tauri rebuild) → PR ✓ → Out

- Cast: Dev
- Problem: Local `./scripts/build-eitan-desktop.sh` opened Tauri’s deprecated drag-to-Applications DMG in Finder, then auto-launched the replaced app into Create identity / work-email SSO. Close + reopen `~/Applications` restored the session.
- Fix: Default `--bundles app` (no DMG/Finder). Local ditto into `~/Applications/Eitan-Buzz.app` without `open`. Gitignore generated `tauri.release.conf.json`. EITAN.md documents curl installer as the supported path.
- Evidence: script + CLI help / Tauri updater docs. Full rebuild not run in-lane (10+ min); live Finder-closed + `*.app.tar.gz` not watched.
- PR: https://github.com/avi-zloof/buzz/pull/38
