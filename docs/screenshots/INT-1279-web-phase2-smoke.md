# INT-1279 web Phase 2 smoke

```bash
cd desktop
pnpm build:web
pnpm exec vite preview --port 4173 --strictPort --host 127.0.0.1 &
pnpm exec playwright test -c playwright.web-smoke.config.ts
```

## Covered on web (buzz2)

- Agents directory (kind:10100 read-only + desktop-only notice)
- Settings gating (desktop-only sections hidden)
- Workflows list (relay kind:30620 via HTTP bridge)
- Message send, edit, reaction, thread reply, delete, search hit

## Desktop-only (explicit UX)

- Local agent spawn / harness start
- Respond-to / allowlist writes (kind:10100 republish via desktop harness)
- Web reads `respond_to` + `respond_to_allowlist` from relay profiles

**Completion: ~92% — Risk: Low**
