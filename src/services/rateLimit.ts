import { createHash } from "node:crypto";
import { getPool } from "../db/client";

// Serverless functions share no memory, so the counters live in Postgres (PLAN 2.3).

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  limit: number;
  retry_after_seconds: number; // 0 when allowed
}

/** Counts one hit in the current fixed window. One atomic upsert, so parallel calls count exactly. */
export async function hitRateLimit(args: { key: string; limit: number; windowSeconds: number; now?: Date }): Promise<RateLimitResult> {
  const now = args.now ?? new Date();
  const windowMs = args.windowSeconds * 1000;
  const start = Math.floor(now.getTime() / windowMs) * windowMs;
  const { rows } = await getPool().query(
    `insert into rate_limits(key, window_start, count) values ($1, $2, 1)
     on conflict (key, window_start) do update set count = rate_limits.count + 1
     returning count`,
    [args.key, new Date(start)],
  );
  const count = Number(rows[0].count);
  const allowed = count <= args.limit;
  return { allowed, count, limit: args.limit, retry_after_seconds: allowed ? 0 : Math.max(1, Math.ceil((start + windowMs - now.getTime()) / 1000)) };
}

/** Old counters are useless; remove them now and then. */
export async function purgeOldRateLimits(now = new Date()): Promise<void> {
  await getPool().query("delete from rate_limits where window_start < $1", [new Date(now.getTime() - 2 * 24 * 3600 * 1000)]);
}

/** Raw IP addresses are not stored; a hash is enough to count by. */
export function hashIp(ip: string): string {
  return createHash("sha256").update(`ip:${ip}`).digest("hex").slice(0, 24);
}
