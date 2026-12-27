import { getPool } from "../db/client";
import { hashIp, hitRateLimit } from "./rateLimit";
import type { Offered } from "../agent/dishes";
import type { Facts } from "../agent/grounding";
import { fail, type Result } from "./types";

// Chat storage (PLAN 2.3). Every query is scoped by user_id.

const HISTORY_LIMIT = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface GateRecord {
  confirmationId: string | null;
  confirmTotal: number | null;
  shown: boolean;
}

/** A new conversation, or the given one if it is this user's. */
export async function openConversation(userId: string, id?: unknown): Promise<Result<{ id: string }>> {
  if (id === undefined || id === null) {
    const { rows } = await getPool().query("insert into conversations(user_id) values ($1) returning id", [userId]);
    return { ok: true, id: rows[0].id };
  }
  if (typeof id === "string" && UUID.test(id)) {
    const { rows } = await getPool().query("update conversations set updated_at=now() where id=$1 and user_id=$2 returning id", [id, userId]);
    if (rows[0]) return { ok: true, id: rows[0].id };
  }
  return fail("INVALID_INPUT", "There is no such conversation. Leave conversation_id out to start a new one.", { reason: "CONVERSATION_NOT_FOUND" });
}

export async function addMessage(userId: string, conversationId: string, role: "user" | "assistant", content: string, seen: string[] = [], facts?: Facts, offer: Offered[] = []): Promise<void> {
  await getPool().query(
    "insert into messages(conversation_id, user_id, role, content, parts) values ($1,$2,$3,$4,$5::jsonb)",
    [conversationId, userId, role, content, seen.length || facts || offer.length ? JSON.stringify({ seen: seen.length ? seen : undefined, facts, offer: offer.length ? offer : undefined }) : null],
  );
}

/** The last messages, oldest first, plus the dishes the latest tool searches showed and the facts of every tool result. */
export async function loadHistory(userId: string, conversationId: string) {
  const { rows } = await getPool().query(
    "select role, content, parts from messages where conversation_id=$1 and user_id=$2 order by created_at desc limit $3",
    [conversationId, userId, HISTORY_LIMIT],
  );
  const seen: string[] = rows.find((r) => r.parts?.seen)?.parts.seen ?? [];
  const facts: Facts[] = rows.flatMap((r) => (r.parts?.facts ? [r.parts.facts] : []));
  // An offer is open only while it was made by the last reply.
  const offer: Offered[] = rows.find((r) => r.role === "assistant")?.parts?.offer ?? [];
  const messages = rows
    .reverse()
    .filter((r) => r.content !== "")
    .map((r) => ({ role: r.role as "user" | "assistant", content: r.content as string }));
  return { messages, seen, facts, offer };
}

export async function loadGate(userId: string, conversationId: string): Promise<GateRecord> {
  const { rows } = await getPool().query("select * from conversation_state where conversation_id=$1 and user_id=$2", [conversationId, userId]);
  const r = rows[0];
  return { confirmationId: r?.pending_confirmation_id ?? null, confirmTotal: r?.second_total ?? null, shown: !!r?.pending_shown_at };
}

export async function saveGate(userId: string, conversationId: string, gate: GateRecord): Promise<void> {
  await getPool().query(
    `insert into conversation_state(conversation_id, user_id, pending_confirmation_id, pending_shown_at, second_total, second_prompt_shown_at)
     values ($1, $2, $3, case when $4 then now() end, $5, case when $4 and $5::int is not null then now() end)
     on conflict (conversation_id) do update set pending_confirmation_id=excluded.pending_confirmation_id,
       pending_shown_at=excluded.pending_shown_at, second_total=excluded.second_total,
       second_prompt_shown_at=excluded.second_prompt_shown_at, updated_at=now()
     where conversation_state.user_id=$2`,
    [conversationId, userId, gate.confirmationId, gate.shown, gate.confirmTotal],
  );
}

/** Daily caps so a public demo cannot burn the free LLM quota. */
export async function checkChatLimits(ip: string, env: Record<string, string | undefined> = process.env): Promise<Result<{}>> {
  const windowSeconds = 24 * 3600;
  const perIp = await hitRateLimit({ key: `chat:ip:${hashIp(ip)}`, limit: Number(env.CHAT_LIMIT_PER_IP_DAY) || 100, windowSeconds });
  // A blocked IP does not use up the global budget.
  const hit = perIp.allowed ? await hitRateLimit({ key: "chat:global", limit: Number(env.CHAT_LIMIT_GLOBAL_DAY) || 600, windowSeconds }) : perIp;
  if (!hit.allowed) return fail("RATE_LIMITED", "The daily chat limit is reached. The cart and order API still work.", { retry_after_seconds: hit.retry_after_seconds });
  return { ok: true };
}
