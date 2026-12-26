import { handleChat } from "./handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Wrapped so Next's second argument is never mistaken for the test dependencies.
export const POST = (req: Request) => handleChat(req);
