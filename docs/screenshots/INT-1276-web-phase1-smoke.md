# INT-1276 web Phase 1 smoke

```bash
. ./bin/activate-hermit
cd desktop
pnpm build:web
pnpm exec vite preview --mode web --base /app/ --port 4173 --host 127.0.0.1 --strictPort
pnpm exec playwright test -c playwright.web-smoke.config.ts
node --test src/shared/api/webRelayHttp.test.mjs
```

Covers: machine onboarding → buzz2 join → community onboarding → Welcome channel → **members sidebar (kind:39002)** → send message → `@Fizz` (or first eligible agent) mention autocomplete + send → optional live agent reply wait.

Live relay-agent **reply** on buzz2 requires a kind:10100 agent present in the channel with an ACP harness running. Persona-only `@Fizz` mentions publish correctly on web; Welcome-team managed agents are still desktop/Tauri-provisioned, so the smoke test **annotates ENV_GAP** when no reply arrives within 90s rather than silently passing.
