import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SERVER_INSTRUCTIONS } from "./instructions";
import { registerTools } from "./tools";

// A new server per request: stateless mode keeps nothing between calls.
// userId comes from the verified bearer token and is baked into every tool.
export function createMcpServer(userId: string): McpServer {
  const server = new McpServer(
    { name: "twiggy-genie", version: "0.3.0" },
    { instructions: SERVER_INSTRUCTIONS },
  );
  registerTools(server, userId);
  return server;
}
