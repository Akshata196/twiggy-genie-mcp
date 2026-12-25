import { makeError, type ErrorCode, type ErrorInfo } from "../core/errors";

/** Every service returns this: data on success, an ErrorInfo (with what_to_do) on failure. */
export type Ok<T> = { ok: true } & T;
export type Fail = { ok: false; error: ErrorInfo };
export type Result<T> = Ok<T> | Fail;

export function fail(code: ErrorCode, message: string, details: Record<string, unknown> = {}, what_to_do?: string): Fail {
  return { ok: false, error: makeError(code, message, details, what_to_do) };
}

export function failWith(error: ErrorInfo): Fail {
  return { ok: false, error };
}
