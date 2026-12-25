import { authenticate } from "../../../services/auth";
import { makeError, type ErrorInfo } from "../../../core/errors";

// Shared by every REST route. Routes stay thin: read the request, call one service, send the answer.

export const COOKIE_NAME = "twiggy_session";
const MAX_BODY_BYTES = 4096;

const STATUS: Record<string, number> = {
  UNAUTHORIZED: 401, INVALID_CREDENTIALS: 401,
  INVALID_INPUT: 400, QUANTITY_INVALID: 400,
  RATE_LIMITED: 429,
  DISH_NOT_FOUND: 404, RESTAURANT_NOT_FOUND: 404, ORDER_NOT_FOUND: 404, CONFIRMATION_UNKNOWN: 404,
  EMAIL_TAKEN: 409, DIFFERENT_RESTAURANT: 409, CONFIRMATION_EXPIRED: 409, CONFIRMATION_CART_CHANGED: 409,
  SECOND_CONFIRMATION_REQUIRED: 409, CANNOT_CANCEL_NOW: 409,
  ALLERGEN_CONFLICT: 422, DIET_CONFLICT: 422, RESTAURANT_CLOSED: 422, BUDGET_EXCEEDED: 422, CART_TOO_LARGE: 422, EMPTY_CART: 422,
};

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });
}

export function errorResponse(error: ErrorInfo): Response {
  const headers: Record<string, string> = {};
  if (error.code === "UNAUTHORIZED") headers["www-authenticate"] = 'Bearer realm="twiggy"';
  const retry = error.details?.retry_after_seconds;
  if (error.code === "RATE_LIMITED" && typeof retry === "number") headers["retry-after"] = String(retry);
  return json({ error }, STATUS[error.code] ?? 400, headers);
}

/** A service result becomes JSON: the data on success (without the ok flag), the error envelope otherwise. */
export function fromResult(result: { ok: true } | { ok: false; error: ErrorInfo }, successStatus = 200, shape?: (data: Record<string, unknown>) => unknown): Response {
  if (!result.ok) return errorResponse(result.error);
  const { ok: _ok, ...data } = result as unknown as Record<string, unknown>;
  return json(shape ? shape(data) : data, successStatus);
}

export function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
}

/** Bearer header first, then the httpOnly cookie the web UI uses. */
export function tokenFrom(req: Request): string | null {
  const bearer = /^Bearer (.+)$/i.exec(req.headers.get("authorization") ?? "");
  if (bearer) return bearer[1].trim();
  const cookie = new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([^;]+)`).exec(req.headers.get("cookie") ?? "");
  return cookie ? decodeURIComponent(cookie[1]) : null;
}

export function sessionCookie(token: string, hours = 24 * 7): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${hours * 3600}${secure}`;
}

export const clearedCookie = `${COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`;

/** Reads a JSON body of at most 4 KB. An empty body counts as {}. */
export async function readJson(req: Request): Promise<{ ok: true; body: unknown } | { ok: false; response: Response }> {
  const declared = Number(req.headers.get("content-length"));
  const tooBig = () => ({ ok: false as const, response: json({ error: makeError("INVALID_INPUT", `The request body is larger than ${MAX_BODY_BYTES} bytes.`) }, 413) });
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return tooBig();
  const text = await req.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) return tooBig();
  if (text.trim() === "") return { ok: true, body: {} };
  try {
    return { ok: true, body: JSON.parse(text) };
  } catch {
    return { ok: false, response: errorResponse(makeError("INVALID_INPUT", "The request body is not valid JSON.")) };
  }
}

/** Runs the handler only for a valid token. Unexpected errors become a plain 500 with no details. */
export async function withUser(req: Request, handler: (userId: string, token: string) => Promise<Response>): Promise<Response> {
  return guarded(async () => {
    const token = tokenFrom(req);
    const auth = token ? await authenticate(token) : null;
    if (!auth || !token) return errorResponse(makeError("UNAUTHORIZED", "Missing or invalid token."));
    return handler(auth.userId, token);
  });
}

export async function guarded(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (err) {
    console.error("api error:", err instanceof Error ? err.message : "unknown"); // message only, never request data
    return json({ error: { code: "INTERNAL_ERROR", message: "Something went wrong on the server.", what_to_do: "Try again in a moment.", details: {} } }, 500);
  }
}

// ---------- query-string helpers for GET /api/restaurants ----------

const num = (v: string | null) => (v === null || v.trim() === "" ? undefined : Number(v));
const bool = (v: string | null) => (v === null ? undefined : v === "true" || v === "1");
const list = (v: string | null) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : undefined);

export function dishFiltersFromQuery(q: URLSearchParams) {
  return {
    dish_query: q.get("dish_query") ?? undefined,
    veg_only: bool(q.get("veg_only")),
    min_spice: num(q.get("min_spice")),
    max_spice: num(q.get("max_spice")),
    max_price: num(q.get("max_price")),
    max_eta_minutes: num(q.get("max_eta_minutes")),
    avoid_allergens: list(q.get("avoid_allergens")),
    diet: q.get("diet") ?? undefined,
  };
}

export function searchFiltersFromQuery(q: URLSearchParams) {
  return {
    ...dishFiltersFromQuery(q),
    query: q.get("query") ?? undefined,
    cuisine: q.get("cuisine") ?? undefined,
    min_rating: num(q.get("min_rating")),
    open_only: bool(q.get("open_only")),
    limit: num(q.get("limit")),
  };
}
