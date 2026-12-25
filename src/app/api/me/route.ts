import { getProfile, updateProfile } from "../../../services/profile";
import { errorResponse, fromResult, json, readJson, withUser } from "../_lib/http";
import { makeError } from "../../../core/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  return withUser(req, async (userId) => {
    const profile = await getProfile(userId);
    return profile ? json({ profile }) : errorResponse(makeError("UNAUTHORIZED", "This account no longer exists."));
  });
}

export async function PATCH(req: Request): Promise<Response> {
  return withUser(req, async (userId) => {
    const body = await readJson(req);
    if (!body.ok) return body.response;
    return fromResult(await updateProfile(userId, body.body));
  });
}
