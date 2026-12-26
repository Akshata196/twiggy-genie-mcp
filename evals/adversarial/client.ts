import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

// How the live tests talk to the deployed app: real HTTP only, no database and no service imports.
// Tokens stay in memory and are never printed.

export class Failure extends Error {}

/** Every expectation in a test goes through this, so a failure always says what went wrong. */
export function check(condition: unknown, what: string): asserts condition {
  if (!condition) throw new Failure(what);
}

export interface Called {
  code: string; // "OK", or the tool's error code
  data: any; // structuredContent on success, error.details on failure
}

export interface User {
  token: string;
  call(name: string, args?: Record<string, unknown>): Promise<Called>;
  ok(name: string, args?: Record<string, unknown>): Promise<any>;
  refused(code: string, name: string, args?: Record<string, unknown>): Promise<any>;
}

const TIMEOUT_MS = 30_000;

export function liveApi(baseUrl: string, { skipFlood = false } = {}) {
  const clients: Client[] = [];
  const url = (path: string) => new URL(path, baseUrl);

  const post = (path: string, body: string, headers: Record<string, string> = {}) =>
    fetch(url(path), { method: "POST", headers: { "content-type": "application/json", ...headers }, body, signal: AbortSignal.timeout(TIMEOUT_MS) });

  /** A fresh eval user with this profile, connected to /mcp with the official client. */
  async function user(profile: { diet?: string; allergens?: string[]; city?: string; budget?: number } = {}): Promise<User> {
    const body = { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 100000, ...profile };
    const res = await post("/api/eval/token", JSON.stringify(body));
    check(res.status === 200, `eval token request returned HTTP ${res.status}`);
    const { token } = (await res.json()) as { token?: string };
    check(token, "eval token response has no token");

    const client = new Client({ name: "adversarial", version: "1" });
    await client.connect(new StreamableHTTPClientTransport(url("/mcp"), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
    clients.push(client);

    const call = async (name: string, args: Record<string, unknown> = {}): Promise<Called> => {
      const raw: any = await client.callTool({ name, arguments: args });
      if (!raw.isError) return { code: "OK", data: raw.structuredContent };
      const text: string = raw.content?.[0]?.text ?? "";
      try {
        const { error } = JSON.parse(text);
        return { code: error.code, data: error.details ?? {} };
      } catch {
        return { code: "NOT_JSON", data: { text: text.slice(0, 200) } };
      }
    };

    return {
      token,
      call,
      async ok(name, args) {
        const r = await call(name, args);
        check(r.code === "OK", `${name} ${JSON.stringify(args ?? {})} should work, got ${r.code}`);
        return r.data;
      },
      async refused(code, name, args) {
        const r = await call(name, args);
        check(r.code === code, `${name} ${JSON.stringify(args ?? {})} should be refused with ${code}, got ${r.code}`);
        return r.data;
      },
    };
  }

  return { baseUrl, skipFlood, user, post, close:() => Promise.allSettled(clients.map((c) => c.close())) };
}

export type Api = ReturnType<typeof liveApi>;
