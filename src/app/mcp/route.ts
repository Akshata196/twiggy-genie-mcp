import { handleMcpRequest } from "@/mcp/handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Wrapped so Next's second argument is never mistaken for the authenticator.
export const GET = (req: Request) => handleMcpRequest(req);
export const POST = (req: Request) => handleMcpRequest(req);
export const DELETE = (req: Request) => handleMcpRequest(req);
export const OPTIONS = (req: Request) => handleMcpRequest(req);
