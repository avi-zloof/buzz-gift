# INT-1279 web Phase 2 smoke

See [INT-1279-web-smoke-runbook.md](./INT-1279-web-smoke-runbook.md) for the canonical preview + Playwright commands.

```bash
cd desktop
pnpm exec playwright test -c playwright.web-smoke.config.ts web-phase2-smoke.spec.ts
```

## Covered on web (buzz2)

- Agents directory (kind:10100 read-only + `WebAgentControlNotice`)
- Settings gating (desktop-only sections hidden)
- Workflows list (relay kind:30620 via HTTP bridge; enabled for `"web"` in manifest)
- Message send, edit, reaction, thread reply, delete, search hit

## Desktop-only (explicit UX)

- Local agent spawn / harness start
- Respond-to / allowlist writes (kind:10100 republish via desktop harness)
- Web reads `respond_to` + `respond_to_allowlist` from relay profiles

**Smoke checklist completion: ~48% of Phase 2 plan — DMG parity ~38% — Risk: Medium** (honest; not production parity with DMG)
