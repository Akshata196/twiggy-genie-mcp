"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CartView } from "../../services/cart";
import type { OrderView } from "../../services/orders";
import type { Profile } from "../../services/profile";
import { api } from "./api";
import { AuthForm, type DemoLogin } from "./AuthForm";
import { CartPanel, type Preview } from "./CartPanel";
import { Chat } from "./Chat";
import { ProfileForm } from "./ProfileForm";
import type { CartChange, Shop } from "./shop";

type Tab = "chat" | "cart" | "profile";

const DIETS: Record<string, string> = { nonveg: "Non-veg", eggetarian: "Eggetarian", veg: "Vegetarian", jain: "Jain" };

export function App({ demo }: { demo: DemoLogin }) {
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined); // undefined = still loading
  const load = useCallback(async () => {
    const res = await api("/api/me");
    setProfile(res.ok ? res.data.profile : null);
  }, []);
  useEffect(() => { load(); }, [load]);

  if (profile === undefined) return <p className="muted loading">Loading…</p>;
  if (profile === null) return <AuthForm demo={demo} onDone={load} />;
  // The key gives each user a fresh screen: no chat or cart is carried over after a logout.
  return <Home key={profile.id} profile={profile} setProfile={setProfile} />;
}

function Home({ profile, setProfile }: { profile: Profile; setProfile: (p: Profile | null) => void }) {
  const [tab, setTab] = useState<Tab>("chat");
  const [cart, setCart] = useState<CartView | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [order, setOrder] = useState<OrderView | null>(null);

  const refreshCart = useCallback(async () => {
    const res = await api("/api/cart");
    if (res.ok) setCart(res.data.cart);
    else if (res.status === 401) setProfile(null);
  }, [setProfile]);

  const refreshOrder = useCallback(async () => {
    const res = await api("/api/orders");
    if (res.ok) setOrder(res.data.orders[0] ?? null);
  }, []);

  useEffect(() => {
    refreshCart();
    refreshOrder();
  }, [refreshCart, refreshOrder]);

  // The server forgets the old preview on every finished turn, so the panel does too.
  const previewThisTurn = useRef(false);
  function onTurnEnd(failed: boolean) {
    if (!failed && !previewThisTurn.current) setPreview(null);
    refreshCart();
    refreshOrder();
  }

  /** Keeps the panel in step with what Genie's tools just did. */
  function onToolResult(name: string, ok: boolean, data: any) {
    if ((name === "preview_order" && ok) || data?.error?.code === "SECOND_CONFIRMATION_REQUIRED") previewThisTurn.current = true;
    if (name === "preview_order" && ok) setPreview(data);
    if (name === "add_to_cart" && ok) setPreview(null);
    if (name === "place_order") {
      if (ok) {
        setOrder(data.order);
        setPreview(null);
      } else if (data?.error?.code === "SECOND_CONFIRMATION_REQUIRED") {
        setPreview((p) => (p ? { ...p, confirmTotal: data.error.details.total } : p));
      }
    }
    if ((name === "cancel_order" || name === "track_order") && ok) {
      api(`/api/orders/${data.order_id}`).then((res) => { if (res.ok) setOrder(res.data.order); });
    }
    if (ok && (name === "add_to_cart" || name === "place_order" || name === "preview_order")) refreshCart();
  }

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ text: string; bad?: boolean; replace?: CartChange } | null>(null);
  useEffect(() => {
    if (!notice || notice.bad || notice.replace) return;
    const timer = setTimeout(() => setNotice(null), 2500);
    return () => clearTimeout(timer);
  }, [notice]);

  /** Every Add button and stepper. It only changes the cart: the user asks for the preview. */
  async function change(c: CartChange) {
    const { name, ...body } = c;
    setSaving(true);
    setNotice(null);
    const res = await api("/api/cart", "POST", body);
    if (res.ok) {
      setCart(res.data.cart);
      setPreview(null); // the server has retired it
      if (c.mode === "add") setNotice({ text: `Added ${name}` });
    } else if (res.error.code === "DIFFERENT_RESTAURANT") {
      setNotice({ text: `One order can only come from one restaurant. Place your ${cart?.restaurant?.name ?? "current"} order first, or replace it with ${name}.`, replace: c });
    } else {
      setNotice({ text: res.error.message, bad: true });
      if (res.status === 401) setProfile(null);
    }
    setSaving(false);
  }
  const shop: Shop = { cart, saving, change };

  async function logout() {
    await api("/api/auth/logout", "POST");
    setProfile(null);
  }

  const count = cart?.lines.reduce((n, l) => n + l.qty, 0) ?? 0;

  return (
    <div className="app">
      <header>
        <div className="brand">
          <span className="logo" aria-hidden="true">G</span>
          Twiggy Genie
        </div>
        <nav>
          <button aria-pressed={tab === "chat"} onClick={() => setTab("chat")}>Chat</button>
          <button className="cart-tab" aria-pressed={tab === "cart"} onClick={() => setTab("cart")}>
            Cart{count > 0 && ` (${count})`}{preview && " •"}
          </button>
          <button aria-pressed={tab === "profile"} onClick={() => setTab("profile")}>Profile</button>
          <button onClick={logout}>Log out</button>
        </nav>
      </header>
      {notice && (
        <div className={notice.bad ? "toast alert" : "toast"} role={notice.bad ? "alert" : "status"}>
          <span>{notice.text}</span>
          {(notice.replace || notice.bad) && <button onClick={() => setNotice(null)}>{notice.replace ? "Keep cart" : "Close"}</button>}
          {notice.replace && <button className="primary" disabled={saving} onClick={() => change({ ...notice.replace!, replace_cart: true })}>Replace cart</button>}
        </div>
      )}
      <ul className="profile-chips" aria-label="Your preferences">
        <li>{DIETS[profile.diet] ?? profile.diet}</li>
        <li>{profile.allergens.length > 0 ? `Allergies: ${profile.allergens.join(", ")}` : "No allergies"}</li>
        {profile.city && <li>{profile.city}</li>}
        {profile.budget !== null && <li>Budget ₹{profile.budget}</li>}
      </ul>
      {/* On a phone the preview card is on the Cart tab, so the chat gets a shortcut to it. */}
      {preview && tab === "chat" && (
        <button className="primary cart-tab preview-link" onClick={() => setTab("cart")}>
          Review order · ₹{preview.summary.total}
        </button>
      )}
      {/* Chat and cart stay mounted so a tab switch loses nothing. On wide screens both are visible. */}
      <div className={`columns show-${tab}`}>
        <div className="main">
          <Chat hidden={tab === "profile"} onToolResult={onToolResult} onTurnStart={() => { previewThisTurn.current = false; }} onTurnEnd={onTurnEnd} shop={shop} />
          {tab === "profile" && <ProfileForm profile={profile} onSaved={(p) => { setProfile(p); setPreview(null); refreshCart(); }} />}
        </div>
        <aside>
          <CartPanel shop={shop} cart={cart} preview={preview} order={order} setPreview={setPreview} setOrder={setOrder} refreshCart={refreshCart} />
        </aside>
      </div>
    </div>
  );
}
