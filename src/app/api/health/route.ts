// Does NOT touch the database, so an uptime pinger can't wake Neon.
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ ok: true });
}
