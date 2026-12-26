import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { handleMcpRequest } from "../../src/mcp/handler";
import { newUser } from "./fixtures";

// An MCP client wired straight to the /mcp handler (no network, real bearer tokens from the test DB).
export interface Called {
  isError: boolean;
  data: any; // structuredContent on success, the parsed envelope on error
  raw: any;
}

export async function connect(token: string, headers: Record<string, string> = {}) {
  const client = new Client({ name: "test", version: "0" });
  const transport = new StreamableHTTPClientTransport(new URL("http://localhost:3000/mcp"), {
    fetch: (url, init) => handleMcpRequest(new Request(url as string, init)),
    requestInit: { headers: { authorization: `Bearer ${token}`, ...headers } },
  });
  await client.connect(transport);
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<Called> => {
    const raw: any = await client.callTool({ name, arguments: args });
    if (raw.isError) {
      const text = raw.content?.[0]?.text ?? "";
      let data: any = null;
      try {
        data = JSON.parse(text);
      } catch {
        data = { ok: false, error: { code: "NOT_JSON", message: text, what_to_do: "" } };
      }
      return { isError: true, data, raw };
    }
    return { isError: false, data: raw.structuredContent, raw };
  };
  return { client, call, close: () => client.close() };
}

export async function mcpUser(profile: Parameters<typeof newUser>[0] = {}) {
  const u = await newUser(profile);
  const c = await connect(u.token);
  return { ...u, ...c };
}

export const code = (r: Called) => (r.isError ? r.data.error.code : "OK");
