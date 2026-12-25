import { createEvalToken } from "../../../../services/auth";
import { clientIp, errorResponse, guarded, json, readJson } from "../../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The public contract: body {diet, allergens, city, budget}, answer exactly {"token": "..."}. */
export async function POST(req: Request): Promise<Response> {
  return guarded(async () => {
    const body = await readJson(req);
    if (!body.ok) return body.response;
    const result = await createEvalToken(body.body, { ip: clientIp(req) });
    return result.ok ? json({ token: result.token }) : errorResponse(result.error);
  });
}
