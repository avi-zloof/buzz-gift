import { defineConfig } from "@playwright/test";

const PREVIEW =
  "pnpm exec vite preview --mode web --base /app/ --port 4173 --host 127.0.0.1 --strictPort";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: [
    "**/web-phase0-smoke.spec.ts",
    "**/web-phase1-smoke.spec.ts",
    "**/web-phase2-smoke.spec.ts",
    "**/web-phase3-smoke.spec.ts",
    "**/web-inbox-smoke.spec.ts",
    "**/web-int1384-channel-websites-smoke.spec.ts",
    "**/web-ui-screenshots.spec.ts",
  ],
  timeout: 180_000,
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4173",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: `pnpm run build:web && ${PREVIEW}`,
    url: "http://127.0.0.1:4173/app/",
    reuseExistingServer: true,
    timeout: 300_000,
  },
});
