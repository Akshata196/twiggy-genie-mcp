import { listOrders, placeOrder } from "../../../services/orders";
import { fromResult, readJson, withUser } from "../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  return withUser(req, async (userId) => fromResult(await listOrders(userId)));
}

/** Place an order: body {confirmation_id, confirm_total?}. */
export async function POST(req: Request): Promise<Response> {
  return withUser(req, async (userId) => {
    const body = await readJson(req);
    if (!body.ok) return body.response;
    const b = (body.body ?? {}) as { confirmation_id?: string; confirm_total?: number };
    return fromResult(await placeOrder(userId, { confirmation_id: b.confirmation_id, confirm_total: b.confirm_total }), 201);
  });
}
