import { timingSafeEqual } from "node:crypto";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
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

// Phase 0 only: one dev token from the environment. Phase 2 replaces this
// with the hashed token table behind src/services.
function bearerIsValid(req: Request): boolean {
  const expected = process.env.MCP_DEV_TOKEN;
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer (.+)$/i.exec(header);
  if (!expected || !match) return false;
  const a = Buffer.from(match[1]);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function handleMcpRequest(req: Request): Promise<Response> {
  const origin = req.headers.get("origin");
  const appOrigin = new URL(req.url).origin;
  if (!isOriginAllowed(origin, appOrigin)) {
    return json(403, { error: "Origin not allowed" });
  }
  const cors = corsHeaders(origin);

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

  if (!bearerIsValid(req)) {
    return json(401, { error: "Missing or invalid bearer token" }, { ...cors, "www-authenticate": 'Bearer realm="twiggy"' });
  }

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless
    enableJsonResponse: true, // plain JSON replies, no SSE needed
  });
  const server = createMcpServer();
  await server.connect(transport);
  const res = await transport.handleRequest(req);
  return withHeaders(res, cors);
}
