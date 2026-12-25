import { menuForUser } from "../../../../../services/browse";
import { dishFiltersFromQuery, fromResult, withUser } from "../../../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return withUser(req, async (userId) => {
    const { id } = await ctx.params;
    const q = new URL(req.url).searchParams;
    return fromResult(await menuForUser(userId, id, { ...dishFiltersFromQuery(q), include_blocked: q.get("include_blocked") === "true" }));
  });
}
