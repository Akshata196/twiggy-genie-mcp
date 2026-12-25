// DNS-rebinding guard from the MCP spec.
// No Origin header (curl, Claude Code, Cursor, Inspector proxy) is allowed.
// If an Origin is present it must be: this app, localhost/127.0.0.1 on any
// port, or listed in MCP_ALLOWED_ORIGINS (comma separated).
export function isOriginAllowed(origin: string | null, appOrigin: string): boolean {
  if (!origin) return true;
  if (origin === appOrigin) return true;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return true;
  const extra = (process.env.MCP_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return extra.includes(origin);
}

export function corsHeaders(origin: string | null): Record<string, string> {
  if (!origin) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-headers": "Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id, Accept",
    "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
    "access-control-expose-headers": "Mcp-Session-Id, WWW-Authenticate",
    vary: "Origin",
  };
}
