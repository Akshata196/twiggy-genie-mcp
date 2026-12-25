import { addToCart, clearCart, viewCart } from "../../../services/cart";
import { fromResult, readJson, withUser } from "../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const asCart = (data: Record<string, unknown>) => ({ cart: data });

export async function GET(req: Request): Promise<Response> {
  return withUser(req, async (userId) => fromResult(await viewCart(userId), 200, asCart));
}

export async function POST(req: Request): Promise<Response> {
  return withUser(req, async (userId) => {
    const body = await readJson(req);
    if (!body.ok) return body.response;
    return fromResult(await addToCart(userId, body.body as never), 200, asCart);
  });
}

export async function DELETE(req: Request): Promise<Response> {
  return withUser(req, async (userId) => fromResult(await clearCart(userId), 200, asCart));
}
