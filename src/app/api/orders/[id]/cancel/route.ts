import { cancelOrder } from "../../../../../services/orders";
import { fromResult, withUser } from "../../../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return withUser(req, async (userId) => fromResult(await cancelOrder(userId, (await ctx.params).id)));
}
