import { login } from "../../../../services/auth";
import { clientIp, fromResult, guarded, readJson, sessionCookie } from "../../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  return guarded(async () => {
    const body = await readJson(req);
    if (!body.ok) return body.response;
    const result = await login(body.body, { ip: clientIp(req) });
    const res = fromResult(result);
    if (result.ok) res.headers.append("set-cookie", sessionCookie(result.token));
    return res;
  });
}
