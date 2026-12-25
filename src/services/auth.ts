import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { canonicalAllergens } from "../core/allergens";
import { getPool, type Queryable } from "../db/client";
import { firstIssue, getProfile, profileFields, type Profile } from "./profile";
import { hashIp, hitRateLimit, purgeOldRateLimits } from "./rateLimit";
import { fail, type Result } from "./types";

const scrypt = promisify(scryptCallback) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;

// ---------- passwords (Node's built-in scrypt, salted, constant-time compare) ----------

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  const parts = typeof stored === "string" ? stored.split("$") : [];
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const expected = Buffer.from(parts[2], "hex");
  const actual = await scrypt(password, Buffer.from(parts[1], "hex"), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// ---------- tokens: random, only the SHA-256 is stored ----------

const WEB_TOKEN_HOURS = 24 * 7;
const EVAL_TOKEN_HOURS = 48;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

async function issueToken(db: Queryable, userId: string, kind: "web" | "mcp" | "eval", hours: number): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.query("insert into tokens(token_hash, user_id, kind, expires_at) values ($1,$2,$3, now() + make_interval(hours => $4))", [sha256(token), userId, kind, hours]);
  return token;
}

/** The user behind a live token, or null. Used by REST and by /mcp. */
export async function authenticate(token: unknown): Promise<{ userId: string } | null> {
  if (typeof token !== "string" || token.length < 20 || token.length > 200) return null;
  const { rows } = await getPool().query("select user_id from tokens where token_hash=$1 and expires_at > now()", [sha256(token)]);
  return rows[0] ? { userId: rows[0].user_id } : null;
}

export async function logout(token: string): Promise<void> {
  await getPool().query("delete from tokens where token_hash=$1", [sha256(token)]);
}

// ---------- signup and login ----------

const signupSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "must be a valid email address"),
  password: z.string().min(8, "must be at least 8 characters").max(200),
  name: profileFields.name.optional(),
  diet: profileFields.diet.optional(),
  allergens: profileFields.allergens.optional(),
  city: profileFields.city.nullish(),
  budget: profileFields.budget.nullish(),
});

const SIGNUP_LIMIT = { limit: 20, windowSeconds: 3600 };
const LOGIN_LIMIT = { limit: 10, windowSeconds: 900 };

async function limited(prefix: string, ip: string, cfg: { limit: number; windowSeconds: number }, now?: Date) {
  const r = await hitRateLimit({ key: `${prefix}:${hashIp(ip)}`, ...cfg, now });
  return r.allowed ? null : fail("RATE_LIMITED", `Too many attempts. Try again in ${r.retry_after_seconds} seconds.`, { retry_after_seconds: r.retry_after_seconds });
}

export async function signup(input: unknown, ctx: { ip: string; now?: Date }): Promise<Result<{ token: string; profile: Profile }>> {
  const blocked = await limited("signup", ctx.ip, SIGNUP_LIMIT, ctx.now);
  if (blocked) return blocked;
  const parsed = signupSchema.safeParse(input);
  if (!parsed.success) return fail("INVALID_INPUT", `Signup failed. ${firstIssue(parsed.error)}`);
  const v = parsed.data;
  const hash = await hashPassword(v.password);
  const { rows } = await getPool().query(
    `insert into users(email, password_hash, name, diet, allergens, city, budget)
     values ($1,$2,$3,$4,$5,$6,$7) on conflict (email) do nothing returning id`,
    [v.email, hash, v.name ?? "", v.diet ?? "nonveg", v.allergens ?? [], v.city ?? null, v.budget ?? null],
  );
  if (!rows[0]) return fail("EMAIL_TAKEN", "An account with this email already exists.");
  const token = await issueToken(getPool(), rows[0].id, "web", WEB_TOKEN_HOURS);
  return { ok: true, token, profile: (await getProfile(rows[0].id))! };
}

// A real hash of a random password, checked when the email is unknown, so timing does not reveal it.
const dummyHash = hashPassword(randomBytes(8).toString("hex"));

export async function login(input: unknown, ctx: { ip: string; now?: Date }): Promise<Result<{ token: string; profile: Profile }>> {
  const blocked = await limited("login", ctx.ip, LOGIN_LIMIT, ctx.now);
  if (blocked) return blocked;
  const body = (input ?? {}) as Record<string, unknown>;
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" && body.password.length <= 200 ? body.password : "";
  const { rows } = await getPool().query("select id, password_hash, is_demo from users where email=$1", [email]);
  const user = rows[0];
  const ok = await verifyPassword(password, user?.password_hash ?? (await dummyHash));
  if (!user || !ok) return fail("INVALID_CREDENTIALS", "Wrong email or password.");
  if (user.is_demo) await purgeDemoData(user.id);
  const token = await issueToken(getPool(), user.id, "web", WEB_TOKEN_HOURS);
  return { ok: true, token, profile: (await getProfile(user.id))! };
}

// ---------- eval users ----------

export interface EvalInput {
  diet: string;
  allergens: string[];
  city: string | null;
  budget: number | null;
}

/** A fresh user with no password (cannot log in) and a 48 hour token. No validation: callers pass clean values. */
export async function createEvalUser(input: EvalInput): Promise<{ userId: string; token: string }> {
  const email = `eval-${randomBytes(12).toString("hex")}@eval.invalid`;
  const { rows } = await getPool().query(
    "insert into users(email, diet, allergens, city, budget, is_eval) values ($1,$2,$3,$4,$5,true) returning id",
    [email, input.diet, canonicalAllergens(input.allergens), input.city, input.budget],
  );
  const token = await issueToken(getPool(), rows[0].id, "eval", EVAL_TOKEN_HOURS);
  return { userId: rows[0].id, token };
}

const evalSchema = z.object({
  diet: profileFields.diet.nullish(),
  allergens: profileFields.allergens.nullish(),
  city: profileFields.city.nullish(),
  budget: profileFields.budget.nullish(),
});

export interface EvalLimits {
  per_ip_per_hour: number;
  global_per_day: number;
}

export function evalLimitsFromEnv(env: Record<string, string | undefined> = process.env): EvalLimits {
  const n = Number(env.EVAL_TOKEN_LIMIT_PER_IP_HOUR);
  return { per_ip_per_hour: Number.isInteger(n) && n > 0 ? n : 120, global_per_day: 3000 };
}

/** POST /api/eval/token: validate, apply the abuse limits, make a fresh user. Returns only the token. */
export async function createEvalToken(
  body: unknown,
  ctx: { ip: string; now?: Date; limits?: EvalLimits },
): Promise<Result<{ token: string }>> {
  const limits = ctx.limits ?? evalLimitsFromEnv();
  const perIp = await hitRateLimit({ key: `eval:ip:${hashIp(ctx.ip)}`, limit: limits.per_ip_per_hour, windowSeconds: 3600, now: ctx.now });
  if (!perIp.allowed) return fail("RATE_LIMITED", `Too many token requests from this address. Try again in ${perIp.retry_after_seconds} seconds.`, { retry_after_seconds: perIp.retry_after_seconds });
  const global = await hitRateLimit({ key: "eval:global", limit: limits.global_per_day, windowSeconds: 86400, now: ctx.now });
  if (!global.allowed) return fail("RATE_LIMITED", "The daily limit for test tokens has been reached. Try again tomorrow.", { retry_after_seconds: global.retry_after_seconds });

  const parsed = evalSchema.safeParse(body);
  if (!parsed.success) return fail("INVALID_INPUT", `Token not created. ${firstIssue(parsed.error)}`);
  const v = parsed.data;

  // No cron on Vercel Hobby, so old test users and counters are cleaned up here.
  await getPool().query("delete from users where is_eval and created_at < now() - make_interval(hours => $1)", [EVAL_TOKEN_HOURS]);
  await purgeOldRateLimits(ctx.now);

  const { token } = await createEvalUser({ diet: v.diet ?? "nonveg", allergens: v.allergens ?? [], city: v.city ?? null, budget: v.budget ?? null });
  return { ok: true, token };
}

// ---------- demo login (public on purpose, PLAN 2.7) ----------

export const DEMO_EMAIL = "demo@twiggy.example";
// Published in the README on purpose. It is a throwaway account with no real data, not a secret.
export const DEMO_PASSWORD = "twiggy-demo-2026";

/** Creates the demo user, or resets its profile if it already exists. Safe to run many times. */
export async function ensureDemoUser(): Promise<void> {
  const hash = await hashPassword(DEMO_PASSWORD);
  await getPool().query(
    `insert into users(email, password_hash, name, diet, allergens, city, budget, is_demo)
     values ($1,$2,'Demo user','veg','{peanut}','Bengaluru',500,true)
     on conflict (email) do update set
       password_hash = $2, name='Demo user', diet='veg', allergens='{peanut}', city='Bengaluru', budget=500, is_demo=true`,
    [DEMO_EMAIL, hash],
  );
}

/** Demo carts and orders older than 24 hours are removed whenever someone logs in as the demo user. */
async function purgeDemoData(userId: string): Promise<void> {
  const pool = getPool();
  await pool.query("delete from orders where user_id=$1 and placed_at < now() - interval '24 hours'", [userId]);
  await pool.query("delete from confirmations where user_id=$1 and created_at < now() - interval '24 hours'", [userId]);
  await pool.query("delete from carts where user_id=$1 and updated_at < now() - interval '24 hours'", [userId]);
  await pool.query("delete from cart_items where user_id=$1 and not exists (select 1 from carts where carts.user_id=$1)", [userId]);
}
