// TEMPORARY Phase 0 route: measures DB round trips from the deployed function.
// Needs the dev bearer token. Removed in Phase 2.
import { neon } from "@neondatabase/serverless";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const expected = process.env.MCP_DEV_TOKEN;
  if (!expected || req.headers.get("authorization") !== `Bearer ${expected}`) {
    return new Response("unauthorized", { status: 401 });
  }
  if (!process.env.DATABASE_URL) return Response.json({ error: "DATABASE_URL not set" }, { status: 500 });
  const sql = neon(process.env.DATABASE_URL);
  const times: number[] = [];
  for (let i = 0; i < 5; i++) {
    const s = performance.now();
    await sql`select 1`;
    times.push(Math.round(performance.now() - s));
  }
  return Response.json({ round_trips_ms: times, vercel_region: process.env.VERCEL_REGION ?? "local" });
}
