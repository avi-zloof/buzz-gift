# INT-1279 — Web vs DMG visual comparison

Captured at **1280×720**. **WEB** = `pnpm build:web` + Playwright against buzz2. **DMG/MOCK** = Tauri E2E mock bridge (`just desktop-screenshot`).

| Surface | Web PNG | DMG / mock PNG | Match notes |
|---------|---------|----------------|-------------|
| Onboarding (create identity) | `INT-1279-ui-onboarding-create.png` | `INT-1275-01-landing.png` (Phase 0 smoke) | Same machine gate + “Create a new identity key”; web requires `--mode web` preview |
| Agents directory | `INT-1279-ui-agents.png` | `INT-1279-dmg-ref-agents.png` | Layout matches; **web adds `WebAgentControlNotice`** (desktop-only spawn/harness) |
| Settings | `INT-1279-ui-settings.png` | `INT-1279-dmg-ref-settings.png` | Profile/appearance/notifications align; web hides mobile/Tauri-only nav |
| Sidebar | `INT-1279-ui-sidebar.png` | `INT-1279-dmg-ref-sidebar.png` | Channel list parity; **web hides Projects** pinned header; workflows visible when `"web"` in manifest |
| Channel timeline | `INT-1279-ui-channel.png` | `INT-1279-dmg-ref-channel.png` | Message rows + composer match; no huddle/git chrome on web |
| Composer | `INT-1279-ui-composer.png` | `INT-1279-dmg-ref-composer.png` | Same TipTap shell; web `@mention` uses builtin personas + relay agents |

## Expected web-only deltas (not regressions)

- **`WebAgentControlNotice`** on Agents + profile agent sections
- **No Projects / Huddle / git** surfaces (unbridged on web)
- **Home inbox stub banner** when `getHomeFeed` is empty
- **Persona @mention** autocomplete works; **local harness spawn** remains desktop-only
- **Workflows** enabled for web via `preview-features.json` `"web"` platform (HTTP kind:30620 bridge)

## Honest parity (INT-1279)

- **~38%** of full DMG feature surface
- **~48%** of Phase 2 web control-plane checklist (smoke-covered paths)
- Smoke green ≠ production parity with DMG

Runbook: [INT-1279-web-smoke-runbook.md](./INT-1279-web-smoke-runbook.md)
