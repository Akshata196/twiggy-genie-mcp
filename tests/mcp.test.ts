import { describe, it, expect, beforeAll } from "vitest";
import { handleMcpRequest } from "@/mcp/handler";

const TOKEN = "test-token-not-a-secret-0123456789";
// The real token table is tested in tests/db. Here a stand-in keeps these tests free of the database.
const fakeAuth = async (t: string) => (t === TOKEN ? { userId: "u1" } : null);
const call = (req: Request) => handleMcpRequest(req, fakeAuth);
const APP = "https://twiggy.example";

beforeAll(() => {
  process.env.MCP_ALLOWED_ORIGINS = "";
});

function rpc(method: string, params: object = {}, headers: Record<string, string> = {}, id = 1) {
  return new Request(`${APP}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
}
const auth = { authorization: `Bearer ${TOKEN}` };
const init = {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "test", version: "0" },
};

describe("/mcp", () => {
  it("returns 401 with WWW-Authenticate when no token", async () => {
    const res = await call(rpc("tools/list"));
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toMatch(/^Bearer/);
  });

  it("returns 401 for a wrong token", async () => {
    const res = await call(rpc("tools/list", {}, { authorization: "Bearer nope" }));
    expect(res.status).toBe(401);
  });

  it("tools/list returns exactly the 8 contract tools and no ping", async () => {
    const res = await call(rpc("tools/list", {}, auth));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.tools.map((t: { name: string }) => t.name).sort()).toEqual(
      ["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"],
    );
  });

  it("a GET gets 405: stateless mode has no server-initiated stream, so clients must not wait on one", async () => {
    const res = await call(new Request(`${APP}/mcp`, { method: "GET", headers: { accept: "text/event-stream", ...auth } }));
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toMatch(/POST/);
  });

  it("initialize result contains instructions", async () => {
    const res = await call(rpc("initialize", init, auth));
    const body = await res.json();
    expect(body.result.instructions).toMatch(/preview_order/);
  });

  it("works with no Origin header", async () => {
    const res = await call(rpc("tools/list", {}, auth));
    expect(res.status).toBe(200);
  });

  it("allows the local Inspector origin", async () => {
    const res = await call(rpc("tools/list", {}, { ...auth, origin: "http://localhost:6274" }));
    expect(res.status).toBe(200);
  });

  it("allows the app's own origin", async () => {
    const res = await call(rpc("tools/list", {}, { ...auth, origin: APP }));
    expect(res.status).toBe(200);
  });

  it("refuses an unknown origin with 403", async () => {
    const res = await call(rpc("tools/list", {}, { ...auth, origin: "https://evil.example" }));
    expect(res.status).toBe(403);
  });

  it("OPTIONS preflight gives CORS headers for an allowed origin only", async () => {
    const ok = await call(
      new Request(`${APP}/mcp`, { method: "OPTIONS", headers: { origin: "http://127.0.0.1:6274" } }),
    );
    expect(ok.status).toBe(204);
    expect(ok.headers.get("access-control-allow-headers")).toMatch(/Authorization/i);
    const bad = await call(
      new Request(`${APP}/mcp`, { method: "OPTIONS", headers: { origin: "https://evil.example" } }),
    );
    expect(bad.status).toBe(403);
  });
});
