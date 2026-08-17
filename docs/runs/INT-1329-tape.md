# INT-1329 tape

Plan ✓ → Cast{Dev} → Attempt1 ✓ → PR ✓ → Out

- Cast: Dev
- Problem: Check for Updates was only in Settings; user wanted it in the top Eitan-Buzz menu (Cursor-style).
- Fix: Native macOS app-menu item after About; emit `check-for-updates`; `useUpdater` calls existing `checkForUpdate()`.
- PR: https://github.com/avi-zloof/buzz/pull/41
