# INT-1327 tape

Plan ✓ → Cast{Dev} → Attempt1 ✓ → Live latest.json 0.7.0 ✓ → Out

- Cast: Dev
- Problem: Public Desktop was 0.6.9; user asked for 0.7.
- Ship: Bump 0.6.9 → 0.7.0; `./scripts/build-eitan-desktop.sh` with INT-1326 (`--bundles app`, no auto-open). Published to updates.aviz.co.il.
- Evidence: `latest.json` version 0.7.0, url `Eitan.Buzz_0.7.0_aarch64.app.tar.gz`; `~/Applications/Eitan-Buzz.app` CFBundleShortVersionString 0.7.0.
- PR: https://github.com/avi-zloof/buzz/pull/39
