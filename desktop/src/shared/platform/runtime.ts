/** True when the desktop bundle is built with Vite `--mode web` (browser SPA). */
export function isWebClient(): boolean {
  return import.meta.env.MODE === "web";
}
