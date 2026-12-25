import { previewOrder } from "../../../../services/orders";
import { fromResult, readJson, withUser } from "../../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  return withUser(req, async (userId) => {
    const body = await readJson(req);
    if (!body.ok) return body.response;
    const budget = (body.body as { budget?: number | null } | null)?.budget;
    return fromResult(await previewOrder(userId, { budget }));
  });
}
