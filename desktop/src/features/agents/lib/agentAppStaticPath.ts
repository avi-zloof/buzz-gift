/** Pure validation for agent App path-2 (file or directory on the owner's machine). */

export type AgentAppStaticPathErrorCode =
  | "empty"
  | "not_found"
  | "not_readable"
  | "not_file_or_directory"
  | "directory_missing_index";

export type AgentAppStaticPathValidation =
  | { ok: true; kind: "file" | "directory"; resolvedPath: string }
  | { ok: false; code: AgentAppStaticPathErrorCode; message: string };

export function agentAppStaticPathErrorMessage(
  code: AgentAppStaticPathErrorCode,
  path?: string,
): string {
  switch (code) {
    case "empty":
      return "App path is required.";
    case "not_found":
      return `App path does not exist: ${path ?? "path"}`;
    case "not_readable":
      return `App path is not readable: ${path ?? "path"}`;
    case "not_file_or_directory":
      return `App path is not a file or directory: ${path ?? "path"}`;
    case "directory_missing_index":
      return `App directory has no index.html: ${path ?? "path"}`;
    default:
      return "Invalid App path.";
  }
}

/**
 * Browser-safe structural check for draft payloads (existence checks run in Tauri).
 */
export function validateAgentAppStaticPathInput(
  path: string,
): AgentAppStaticPathValidation {
  const trimmed = path.trim();
  if (!trimmed) {
    return {
      ok: false,
      code: "empty",
      message: agentAppStaticPathErrorMessage("empty"),
    };
  }
  return { ok: true, kind: "directory", resolvedPath: trimmed };
}
