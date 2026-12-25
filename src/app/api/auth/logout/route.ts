import { logout } from "../../../../services/auth";
import { clearedCookie, json, withUser } from "../../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  return withUser(req, async (_userId, token) => {
    await logout(token);
    return json({ logged_out: true }, 200, { "set-cookie": clearedCookie });
  });
}
