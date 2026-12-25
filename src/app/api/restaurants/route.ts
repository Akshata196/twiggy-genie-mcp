import { searchForUser } from "../../../services/browse";
import { fromResult, searchFiltersFromQuery, withUser } from "../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  return withUser(req, async (userId) => {
    const filters = searchFiltersFromQuery(new URL(req.url).searchParams);
    return fromResult(await searchForUser(userId, filters));
  });
}
