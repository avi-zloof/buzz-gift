export { isTauri } from "@tauri-apps/api/core";

/** True when the desktop bundle is built with Vite `--mode web` (browser SPA). */
export function isWebClient(): boolean {
  return typeof import.meta !== "undefined" && import.meta.env?.MODE === "web";
}
