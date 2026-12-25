import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SERVER_INSTRUCTIONS } from "./instructions";

// A new server per request: stateless mode keeps nothing between calls.
export function createMcpServer(): McpServer {
  const server = new McpServer(
    { name: "twiggy-genie", version: "0.1.0" },
    { instructions: SERVER_INSTRUCTIONS },
  );
  server.registerTool(
    "ping",
    { description: "Check that the server is alive. Returns 'pong'." },
    async () => ({ content: [{ type: "text", text: "pong" }] }),
  );
  return server;
}
