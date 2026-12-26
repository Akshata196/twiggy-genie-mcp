// Keeps credentials out of logs, error reports and test output.
// Why this exists: when a pooled database connection dropped, the driver's error carried the whole
// client object, including connectionParameters.password, and the test runner printed it.

const PATTERNS: [RegExp, string][] = [
  // scheme://user:password@host  ->  scheme://[redacted]@host
  [/([a-z][a-z0-9+.-]*:\/\/)[^\s/@'"]*:[^\s/@'"]*@/gi, "$1[redacted]@"],
  // password: 'x', password=x, secret: x, token=x, api_key: x
  [/\b(password|passwd|secret|api[_-]?key|token)\b(["']?\s*[:=]\s*["']?)[^\s,"'}]+/gi, "$1$2[redacted]"],
  // Authorization: Bearer abc.def
  [/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [redacted]"],
  // Neon-style database passwords
  [/\bnpg_[A-Za-z0-9]+/g, "[redacted]"],
];

export function redactSecrets(text: string): string {
  return PATTERNS.reduce((out, [re, replacement]) => out.replace(re, replacement), text);
}

/** Cleans an error in place: drops the attached driver client and redacts message and stack. */
export function scrubError<T>(err: T): T {
  if (typeof err !== "object" || err === null) return err;
  const e = err as Record<string, unknown>;
  try {
    delete e.client;
    if (typeof e.message === "string") e.message = redactSecrets(e.message);
    if (typeof e.stack === "string") e.stack = redactSecrets(e.stack);
  } catch {
    // a frozen error object: nothing more we can do, and nothing here is worth crashing for
  }
  return err;
}

/** One safe line for a log: the error's text with credentials removed, never the object itself. */
export function describeError(err: unknown): string {
  return redactSecrets(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
}
