import { signup } from "../../../../services/auth";
import { clientIp, fromResult, guarded, readJson, sessionCookie } from "../../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  return guarded(async () => {
    const body = await readJson(req);
    if (!body.ok) return body.response;
    const result = await signup(body.body, { ip: clientIp(req) });
    const res = fromResult(result, 201);
    if (result.ok) res.headers.append("set-cookie", sessionCookie(result.token));
    return res;
  });
}
