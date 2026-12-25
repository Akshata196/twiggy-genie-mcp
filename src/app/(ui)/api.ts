// Small fetch helpers for the browser. The session is an httpOnly cookie, so no token is handled here.

export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, any>;
}

export type ApiResult = { ok: true; data: any } | { ok: false; status: number; error: ApiError };

export async function api(path: string, method = "GET", body?: unknown): Promise<ApiResult> {
  try {
    const res = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json();
    if (res.ok) return { ok: true, data };
    return { ok: false, status: res.status, error: data.error };
  } catch {
    return { ok: false, status: 0, error: { code: "NETWORK", message: "Could not reach the server." } };
  }
}

/** "peanut, dairy" → ["peanut", "dairy"] */
export const splitList = (text: string) => text.split(",").map((s) => s.trim()).filter(Boolean);
