"use client";

import { useEffect, useState } from "react";
import type { CartView } from "../../services/cart";
import type { OrderView } from "../../services/orders";
import { api } from "./api";
import { MenuPanel } from "./MenuPanel";
import type { Shop } from "./shop";
import { Stepper } from "./Stepper";

export interface Preview {
  confirmation_id: string;
  expires_at: string;
  summary: CartView;
  requires_second_confirmation: boolean;
  second_confirm_reasons: string[];
  confirmTotal?: number; // set once the server has asked for the second confirmation
}

export function Lines({ lines }: { lines: CartView["lines"] }) {
  return (
    <ul className="lines">
      {lines.map((l) => (
        <li key={l.dish_id}><span>{l.qty} × {l.name}</span><span>₹{l.line_total}</span></li>
      ))}
    </ul>
  );
}

function Totals({ cart }: { cart: CartView }) {
  return (
    <ul className="lines">
      <li className="muted"><span>Subtotal</span><span>₹{cart.subtotal}</span></li>
      <li className="muted"><span>Delivery and tax</span><span>₹{cart.fees}</span></li>
      <li><strong>Total</strong><strong>₹{cart.total}</strong></li>
    </ul>
  );
}

const REASONS: Record<string, string> = {
  HIGH_VALUE: "the total is above ₹2,000",
  OVER_PROFILE_BUDGET: "it is over your usual budget",
  BUDGET_RAISED: "you raised the budget",
};

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

const label = (status: string) => status.charAt(0) + status.slice(1).toLowerCase().replaceAll("_", " ");

function StatusSteps({ status }: { status: string }) {
  const now = STEPS.indexOf(status);
  return (
    <ol className="track" aria-label="Order progress">
      {STEPS.map((s, i) => (
        <li key={s} className={i <= now ? "reached" : ""} aria-current={i === now ? "step" : undefined} title={label(s)}>
          <span className="sr-only">{label(s)}</span>
        </li>
      ))}
    </ol>
  );
}

interface Props {
  shop: Shop;
  cart: CartView | null;
  preview: Preview | null;
  order: OrderView | null;
  setPreview: (p: Preview | null) => void;
  setOrder: (o: OrderView | null) => void;
  refreshCart: () => void;
}

export function CartPanel({ shop, cart, preview, order, setPreview, setOrder, refreshCart }: Props) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null); // the restaurant whose menu is open

  // While an order is moving, read its status every 10 seconds.
  const orderId = order?.id;
  const moving = !!order && order.status !== "DELIVERED" && order.status !== "CANCELLED";
  useEffect(() => {
    if (!orderId || !moving) return;
    const timer = setInterval(async () => {
      const res = await api(`/api/orders/${orderId}`);
      if (res.ok) setOrder(res.data.order);
    }, 10_000);
    return () => clearInterval(timer);
  }, [orderId, moving, setOrder]);

  const count = cart?.lines.reduce((n, l) => n + l.qty, 0) ?? 0;
  const locked = busy || shop.saving;

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    await action();
    setBusy(false);
  }

  const makePreview = () => run(async () => {
    const res = await api("/api/orders/preview", "POST", {});
    if (res.ok) setPreview(res.data);
    else setError(res.error.message);
    refreshCart();
  });

  const place = (p: Preview) => run(async () => {
    const res = await api("/api/orders", "POST", { confirmation_id: p.confirmation_id, confirm_total: p.confirmTotal });
    if (res.ok) {
      setOrder(res.data.order);
      setPreview(null);
    } else if (res.error.code === "SECOND_CONFIRMATION_REQUIRED") {
      setPreview({ ...p, confirmTotal: res.error.details?.total });
    } else {
      setError(res.error.message);
      setPreview(null);
    }
    refreshCart();
  });

  const clear = () => run(async () => {
    const res = await api("/api/cart", "DELETE");
    if (!res.ok) setError(res.error.message);
    setPreview(null);
    refreshCart();
  });

  const cancel = (id: string) => run(async () => {
    const res = await api(`/api/orders/${id}/cancel`, "POST");
    if (!res.ok) setError(res.error.message);
    const latest = await api(`/api/orders/${id}`);
    if (latest.ok) setOrder(latest.data.order);
  });

  return (
    <>
      {error && <p className="alert" role="alert">{error}</p>}

      {preview && (
        <section className="card preview">
          <h2>Review your order</h2>
          <p><strong>{preview.summary.restaurant?.name}</strong></p>
          <Lines lines={preview.summary.lines} />
          <Totals cart={preview.summary} />
          <p className="meta">
            {preview.summary.eta_minutes !== null && `About ${preview.summary.eta_minutes} min · `}
            Valid until {new Date(preview.expires_at).toLocaleTimeString()}
          </p>
          {preview.summary.warnings.map((w, i) => <p key={i} className="warn">{w.message}</p>)}
          {preview.requires_second_confirmation && (
            <p className="warn second" role="status">
              <strong>{preview.confirmTotal === undefined ? "You will be asked to confirm twice" : "Not placed yet: confirm once more"}</strong>
              <br />
              Because {preview.second_confirm_reasons.map((r) => REASONS[r] ?? r).join(" and ")}.
            </p>
          )}
          <button className="primary wide" disabled={locked} onClick={() => place(preview)}>
            {preview.confirmTotal === undefined ? "Place order" : `Confirm ₹${preview.confirmTotal} and place`}
          </button>
          <button className="link" onClick={() => setPreview(null)}>Dismiss</button>
        </section>
      )}

      {!cart || cart.empty ? (
        <p className="meta empty-cart">Your cart is empty.</p>
      ) : (
        <section className="card">
          <h2>Cart · {count} {count === 1 ? "item" : "items"}</h2>
          <p><strong>{cart.restaurant?.name}</strong></p>
          <ul className="lines cart-lines">
            {cart.lines.map((l) => (
              <li key={l.dish_id}>
                <span>{l.name}<br /><span className="muted small">₹{l.unit_price}</span></span>
                <Stepper name={l.name} qty={l.qty} disabled={locked} onSet={(quantity) => shop.change({ dish_id: l.dish_id, name: l.name, quantity, mode: "set" })} />
                <span className="line-total">₹{l.line_total}</span>
              </li>
            ))}
          </ul>
          <Totals cart={cart} />
          {cart.eta_minutes !== null && <p className="meta">About {cart.eta_minutes} min</p>}
          {cart.violations.map((v, i) => <p key={i} className="alert">{v.message}</p>)}
          {cart.warnings.map((w, i) => <p key={i} className="warn">{w.message}</p>)}
          <div className="row">
            <button className="primary" disabled={locked} onClick={makePreview}>Preview order</button>
            <button disabled={locked} onClick={clear}>Clear</button>
          </div>
          {cart.restaurant && menuFor !== cart.restaurant.id && (
            <button className="link" onClick={() => setMenuFor(cart.restaurant!.id)}>Add more items</button>
          )}
          {cart.restaurant && menuFor === cart.restaurant.id && <MenuPanel restaurantId={menuFor} shop={shop} onClose={() => setMenuFor(null)} />}
        </section>
      )}

      {order && (
        <section className="card">
          <h2>Latest order</h2>
          <p><span className={order.status === "CANCELLED" ? "status cancelled" : "status"}>{label(order.status)}</span> {order.restaurant?.name}</p>
          {order.status !== "CANCELLED" && (
            <>
              <StatusSteps status={order.status} />
              <p className="track-ends" aria-hidden="true"><span>Placed</span><span>Delivered</span></p>
            </>
          )}
          <ul className="lines">
            {order.items.map((l) => <li key={l.dish_id}>{l.qty} × {l.name}</li>)}
          </ul>
          <p className="order-total"><span>Total</span><span>₹{order.total}</span></p>
          <p className="meta">Order {order.id}</p>
          {(order.status === "PLACED" || order.status === "ACCEPTED") && (
            <button disabled={busy} onClick={() => cancel(order.id)}>Cancel order</button>
          )}
        </section>
      )}
    </>
  );
}
