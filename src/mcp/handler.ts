import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { authenticate } from "../services/auth";
import { createMcpServer } from "./server";
import { corsHeaders, isOriginAllowed } from "./origin";

function withHeaders(res: Response, extra: Record<string, string>): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(extra)) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
}

function json(status: number, body: object, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

/** Turns a bearer token into a user, or null. The real one reads the token table. */
export type Authenticator = (token: string) => Promise<{ userId: string } | null>;

function bearerToken(req: Request): string | null {
  const match = /^Bearer (.+)$/i.exec(req.headers.get("authorization") ?? "");
  return match ? match[1].trim() : null;
}

export async function handleMcpRequest(req: Request, authenticateToken: Authenticator = authenticate): Promise<Response> {
  const origin = req.headers.get("origin");
  const appOrigin = new URL(req.url).origin;
  if (!isOriginAllowed(origin, appOrigin)) {
    return json(403, { error: "Origin not allowed" });
  }
  const cors = corsHeaders(origin);

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

  const token = bearerToken(req);
  const user = token ? await authenticateToken(token) : null;
  if (!user) {
    return json(401, { error: "Missing or invalid bearer token" }, { ...cors, "www-authenticate": 'Bearer realm="twiggy"' });
  }

  // Stateless mode never sends the client anything on its own, so there is no stream to open
  // and no session to close. 405 tells clients to carry on without one (the MCP spec allows it).
  if (req.method !== "POST") {
    return json(405, { error: "Use POST" }, { ...cors, allow: "POST, OPTIONS" });
  }

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless
    enableJsonResponse: true, // plain JSON replies, no SSE needed
  });
  const server = createMcpServer(user.userId);
  await server.connect(transport);
  const res = await transport.handleRequest(req);
  return withHeaders(res, cors);
}
