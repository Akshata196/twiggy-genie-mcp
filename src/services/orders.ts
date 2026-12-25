import { randomBytes } from "node:crypto";
import { cartHash } from "../core/cartHash";
import { getCatalog } from "../core/catalog";
import { checkCart, type CheckResult } from "../core/guardrails";
import type { Warning } from "../core/types";
import { getPool, withTx, type Queryable } from "../db/client";
import { buildCartView, firstViolation, saveCart, type CartView } from "./cart";
import { loadCartState, NO_SAVED_CONSTRAINTS, supersedeConfirmations, toGuardProfile } from "./cartState";
import { readSettings } from "./settings";
import { canCancel, nextStatusInSeconds, simOffsets, stageAt, stagesReached, type OrderStatus } from "./simulator";
import { fail, type Result } from "./types";

// Preview, place, track and cancel (PLAN 2.5, 2.9). The confirmation id lives here, in code and
// in the database, so no caller (model or human) can place an order without a valid preview.

const CONFIRMATION_MINUTES = 10;
const STATUS_ORDER: OrderStatus[] = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

export interface OrderView {
  id: string;
  status: OrderStatus;
  restaurant: { id: string; name: string } | null;
  items: CheckResult["lines"];
  subtotal: number;
  fees: number;
  total: number;
  eta_minutes: number | null;
  delivery_location: Record<string, unknown> | null;
  placed_at: string;
  cancelled_at: string | null;
}

// ---------- helpers ----------

/** Status now: derived from placed_at, never lower than what was already recorded. */
function statusNow(row: Record<string, any>, now: Date): OrderStatus {
  if (row.status === "CANCELLED") return "CANCELLED";
  const elapsed = (now.getTime() - new Date(row.placed_at).getTime()) / 1000;
  const derived = stageAt(elapsed, simOffsets());
  return STATUS_ORDER.indexOf(derived) >= STATUS_ORDER.indexOf(row.status) ? derived : row.status;
}

function toOrderView(row: Record<string, any>, now: Date): OrderView {
  const restaurant = getCatalog().restaurant(row.restaurant_id);
  return {
    id: row.id,
    status: statusNow(row, now),
    restaurant: restaurant ? { id: restaurant.id, name: restaurant.name } : null,
    items: row.items,
    subtotal: row.subtotal,
    fees: row.fees,
    total: row.total,
    eta_minutes: row.eta_minutes,
    delivery_location: row.address,
    placed_at: new Date(row.placed_at).toISOString(),
    cancelled_at: row.cancelled_at ? new Date(row.cancelled_at).toISOString() : null,
  };
}

function hashFor(userId: string, r: CheckResult): string {
  return cartHash({
    user_id: userId,
    restaurant_id: r.restaurant_id,
    lines: r.lines.map((l) => ({ dish_id: l.dish_id, qty: l.qty, unit_price: l.unit_price })),
    fees: r.fees,
    total: r.total,
    location: r.location,
    constraints: { allergens: r.effective.allergens, diet: r.effective.diet, request_budget: r.effective.request_budget, budget_raised: r.effective.budget_raised },
  });
}

const unknownConfirmation = () =>
  fail("CONFIRMATION_UNKNOWN", "There is no open confirmation with that id for this user.");

// ---------- preview_order ----------

export interface PreviewResult {
  confirmation_id: string;
  expires_at: string;
  summary: CartView;
  warnings: Warning[];
  requires_second_confirmation: boolean;
  second_confirm_reasons: string[];
  instructions: string;
}

export async function previewOrder(userId: string, input: { budget?: number | null } = {}, now = new Date()): Promise<Result<PreviewResult>> {
  return withTx(async (db) => {
    const state = await loadCartState(db, userId, true);
    if (!state) return fail("UNAUTHORIZED", "This account no longer exists.");
    if (state.lines.length === 0) return fail("EMPTY_CART", "The cart is empty, so there is nothing to preview.");

    const result = checkCart(toGuardProfile(state.profile), state.lines, getCatalog(), now, {
      saved: state.saved,
      request: { budget: input?.budget },
      ...readSettings(),
    });
    if (!result.ok) return firstViolation(result.violations);

    // A budget given here is saved like one given to add_to_cart (a raise sets budget_raised).
    await db.query("update carts set request_budget=$2, budget_raised=$3, updated_at=now() where user_id=$1", [userId, result.effective.request_budget, result.effective.budget_raised]);
    await supersedeConfirmations(db, userId);

    const id = `cf_${randomBytes(16).toString("base64url")}`;
    const expires = new Date(now.getTime() + CONFIRMATION_MINUTES * 60 * 1000);
    await db.query(
      "insert into confirmations(id, user_id, cart_hash, total, second_confirm_reasons, expires_at, created_at) values ($1,$2,$3,$4,$5,$6,$7)",
      [id, userId, hashFor(userId, result), result.total, result.second_confirm_reasons, expires, now],
    );
    const second = result.second_confirm_reasons.length > 0;
    return {
      ok: true as const,
      confirmation_id: id,
      expires_at: expires.toISOString(),
      summary: buildCartView(result),
      warnings: result.warnings,
      requires_second_confirmation: second,
      second_confirm_reasons: result.second_confirm_reasons,
      instructions:
        "Show the user the items, the total and the ETA, and wait for the user's own yes before calling place_order with this confirmation_id." +
        (second ? ` This order needs a second confirmation (${result.second_confirm_reasons.join(", ")}): after the first place_order call, show the exact total again and call place_order again with confirm_total.` : ""),
    };
  });
}

// ---------- place_order ----------

export async function placeOrder(
  userId: string,
  input: { confirmation_id?: string; confirm_total?: number },
  now = new Date(),
): Promise<Result<{ order: OrderView; idempotent_replay: boolean }>> {
  const confirmationId = input?.confirmation_id;
  if (typeof confirmationId !== "string" || confirmationId === "") return unknownConfirmation();

  return withTx(async (db) => {
    // Lock the cart first, then the confirmation. Preview locks in the same order, so they cannot deadlock.
    const state = await loadCartState(db, userId, true);
    if (!state) return unknownConfirmation();
    const found = await db.query("select * from confirmations where id=$1 and user_id=$2 for update", [confirmationId, userId]);
    const conf = found.rows[0];
    if (!conf) return unknownConfirmation(); // another user's id looks exactly like a made-up one

    if (conf.status === "CONSUMED") {
      // A retry or the loser of a race: return the order that already exists.
      const existing = await db.query("select * from orders where id=$1 and user_id=$2", [conf.order_id, userId]);
      if (existing.rows[0]) return { ok: true as const, order: toOrderView(existing.rows[0], now), idempotent_replay: true };
      return unknownConfirmation();
    }
    if (conf.status === "SUPERSEDED") return changed();
    if (new Date(conf.expires_at).getTime() <= now.getTime()) {
      return fail("CONFIRMATION_EXPIRED", "That preview expired. A preview is valid for 10 minutes.");
    }

    // Recompute everything from fresh data. Nothing from the preview is trusted except its hash.
    if (state.lines.length === 0) return changed();
    const result = checkCart(toGuardProfile(state.profile), state.lines, getCatalog(), now, { saved: state.saved, ...readSettings() });
    if (!result.ok) return firstViolation(result.violations);
    if (hashFor(userId, result) !== conf.cart_hash) return changed();

    // Second confirmation: over ₹2,000, over the profile budget, or a raised budget.
    const reasons = [...new Set<string>([...(conf.second_confirm_reasons as string[]), ...result.second_confirm_reasons])];
    if (reasons.length > 0) {
      const required = (why: string) =>
        fail(
          "SECOND_CONFIRMATION_REQUIRED",
          `${why} The total is ₹${result.total} (${reasons.join(", ")}). Ask the user to confirm this exact total, then call place_order again with confirm_total=${result.total}.`,
          { total: result.total, reasons, confirmation_id: confirmationId },
        );
      if (!conf.second_confirm_prompted_at) {
        await db.query("update confirmations set second_confirm_prompted_at=$2 where id=$1", [confirmationId, now]);
        return required("This order needs a second confirmation before it is placed.");
      }
      if (input.confirm_total !== result.total) return required("confirm_total is missing or does not match the total.");
    }

    // Consume the id and create the order, atomically.
    const consumed = await db.query(
      "update confirmations set status='CONSUMED' where id=$1 and user_id=$2 and status='ISSUED' and expires_at > $3 and cart_hash=$4 returning id",
      [confirmationId, userId, now, conf.cart_hash],
    );
    if (consumed.rows.length === 0) return changed();

    const orderId = `ord_${randomBytes(9).toString("base64url")}`;
    const address = result.location ? { ...(state.profile.address?.line ? { line: state.profile.address.line } : {}), lat: result.location.lat, lng: result.location.lng, source: result.location.source } : null;
    const inserted = await db.query(
      `insert into orders(id, user_id, restaurant_id, confirmation_id, items, subtotal, fees, total, address, eta_minutes, status, placed_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'PLACED',$11) returning *`,
      [orderId, userId, result.restaurant_id, confirmationId, JSON.stringify(result.lines), result.subtotal, result.fees, result.total, address ? JSON.stringify(address) : null, result.eta_minutes, now],
    );
    await db.query("insert into order_events(order_id, status, at) values ($1,'PLACED',$2)", [orderId, now]);
    await db.query("update confirmations set order_id=$2 where id=$1", [confirmationId, orderId]);
    await saveCart(db, userId, [], null, { ...NO_SAVED_CONSTRAINTS });

    return { ok: true as const, order: toOrderView(inserted.rows[0], now), idempotent_replay: false };
  });
}

function changed() {
  return fail("CONFIRMATION_CART_CHANGED", "The cart, its constraints, the profile or a newer preview changed since this preview, so this id can no longer be used.");
}

// ---------- track_order, cancel_order, list ----------

/** Writes the stages reached so far into order_events (idempotent) and the current status into orders. */
async function syncOrder(db: Queryable, row: Record<string, any>, now: Date): Promise<OrderStatus> {
  if (row.status === "CANCELLED") return "CANCELLED";
  const placedAt = new Date(row.placed_at).getTime();
  const elapsed = (now.getTime() - placedAt) / 1000;
  const reached = stagesReached(elapsed, simOffsets());
  for (const stage of reached) {
    await db.query("insert into order_events(order_id, status, at) values ($1,$2,$3) on conflict do nothing", [row.id, stage.status, new Date(placedAt + stage.offset_s * 1000)]);
  }
  const status = statusNow(row, now);
  if (status !== row.status) await db.query("update orders set status=$2 where id=$1 and status <> 'CANCELLED'", [row.id, status]);
  return status;
}

async function findOrder(db: Queryable, userId: string, orderId: string | undefined) {
  const { rows } = orderId
    ? await db.query("select * from orders where id=$1 and user_id=$2 for update", [orderId, userId])
    : await db.query("select * from orders where user_id=$1 order by placed_at desc limit 1 for update", [userId]);
  return rows[0] as Record<string, any> | undefined;
}

const notFound = () => fail("ORDER_NOT_FOUND", "No order with that id for this user.");

export async function trackOrder(userId: string, orderId?: string, now = new Date()) {
  return withTx(async (db): Promise<Result<{ order_id: string; status: OrderStatus; history: { status: string; at: string }[]; estimated_delivery_minutes: number | null; next_status_in_seconds: number | null; order: OrderView }>> => {
    const row = await findOrder(db, userId, typeof orderId === "string" ? orderId : undefined);
    if (!row) return notFound();
    const status = await syncOrder(db, row, now);
    const events = await db.query("select status, at from order_events where order_id=$1 order by at, status", [row.id]);
    const elapsed = (now.getTime() - new Date(row.placed_at).getTime()) / 1000;
    const fresh = { ...row, status };
    return {
      ok: true as const,
      order_id: row.id,
      status,
      history: events.rows.map((e) => ({ status: e.status as string, at: new Date(e.at).toISOString() })),
      estimated_delivery_minutes: row.eta_minutes, // the real ETA; the status clock above is a demo clock
      next_status_in_seconds: status === "CANCELLED" ? null : nextStatusInSeconds(elapsed, simOffsets()),
      order: toOrderView(fresh, now),
    };
  });
}

export async function cancelOrder(userId: string, orderId: string, now = new Date()) {
  return withTx(async (db): Promise<Result<{ order_id: string; status: OrderStatus; cancelled_at: string }>> => {
    const row = typeof orderId === "string" ? await findOrder(db, userId, orderId) : undefined;
    if (!row) return notFound();
    if (row.status === "CANCELLED") return { ok: true as const, order_id: row.id, status: "CANCELLED", cancelled_at: new Date(row.cancelled_at).toISOString() };

    const elapsed = (now.getTime() - new Date(row.placed_at).getTime()) / 1000;
    const current = statusNow(row, now);
    if (!canCancel(elapsed, simOffsets()) || (current !== "PLACED" && current !== "ACCEPTED")) {
      return fail("CANNOT_CANCEL_NOW", `Order ${row.id} is ${current}. Orders can be cancelled only while PLACED or ACCEPTED.`, { order_id: row.id, status: current });
    }
    await syncOrder(db, row, now);
    await db.query("update orders set status='CANCELLED', cancelled_at=$2 where id=$1", [row.id, now]);
    await db.query("insert into order_events(order_id, status, at) values ($1,'CANCELLED',$2) on conflict do nothing", [row.id, now]);
    return { ok: true as const, order_id: row.id, status: "CANCELLED", cancelled_at: now.toISOString() };
  });
}

export async function listOrders(userId: string, now = new Date()): Promise<Result<{ orders: OrderView[] }>> {
  const { rows } = await getPool().query("select * from orders where user_id=$1 order by placed_at desc limit 50", [userId]);
  return { ok: true, orders: rows.map((r) => toOrderView(r, now)) };
}
