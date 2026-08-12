/**
 * Resolve a path under `desktop/public/` for the current Vite base.
 * Web builds use `base: "/app/"`; desktop/e2e use `"/"`.
 */
export function publicAssetUrl(path: string): string {
  const base = import.meta.env?.BASE_URL ?? "/";
  const normalized = path.startsWith("/") ? path.slice(1) : path;
  return `${base}${normalized}`;
}
