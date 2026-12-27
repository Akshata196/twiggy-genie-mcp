"use client";

import { useState, type FormEvent } from "react";
import { api, splitList } from "./api";

export interface DemoLogin {
  email: string;
  password: string;
}

export function AuthForm({ demo, onDone }: { demo: DemoLogin; onDone: () => void }) {
  const [signup, setSignup] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(path: string, body: unknown) {
    setBusy(true);
    setError("");
    const res = await api(path, "POST", body);
    setBusy(false);
    if (res.ok) onDone();
    else setError(res.error.message);
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    if (!signup) return send("/api/auth/login", { email: f.email, password: f.password });
    send("/api/auth/signup", {
      email: f.email,
      password: f.password,
      name: f.name,
      diet: f.diet,
      allergens: splitList(f.allergens),
      city: f.city.trim() || null,
      budget: f.budget ? Number(f.budget) : null,
    });
  }

  return (
    <main className="auth">
      <section className="pitch">
        <span className="logo" aria-hidden="true">G</span>
        <h1>Twiggy Genie</h1>
        <p className="lead">Order food by chatting. Genie orders only after you say yes.</p>
        <ul className="points">
          <li>Checks your allergies and diet</li>
          <li>Always shows a preview first</li>
          <li>Works in any MCP assistant</li>
        </ul>
      </section>

      <div className="card">
        <button className="primary wide demo" disabled={busy} onClick={() => send("/api/auth/login", demo)}>
          {busy ? "Signing in…" : "Try demo"}
        </button>
        <p className="small">Demo user: vegetarian, peanut allergy, Bengaluru, budget ₹500.</p>
        <div className="or">or</div>

        <form onSubmit={submit}>
          <h2>{signup ? "Sign up" : "Log in"}</h2>
          <label>Email<input name="email" type="email" required autoComplete="email" /></label>
          <label>
            Password
            <input name="password" type="password" required minLength={signup ? 8 : undefined} autoComplete={signup ? "new-password" : "current-password"} />
          </label>
          {signup && (
            <>
              <label>Name<input name="name" maxLength={80} /></label>
              <label>
                Diet
                <select name="diet" defaultValue="nonveg">
                  <option value="nonveg">Non-veg</option>
                  <option value="eggetarian">Eggetarian</option>
                  <option value="veg">Veg</option>
                  <option value="jain">Jain</option>
                </select>
              </label>
              <label>Allergens (comma separated)<input name="allergens" placeholder="peanut, dairy" /></label>
              <label>City<input name="city" maxLength={60} placeholder="Bengaluru" /></label>
              <label>Default budget (₹)<input name="budget" type="number" min={1} step={1} /></label>
            </>
          )}
          {error && <p className="alert" role="alert">{error}</p>}
          <button className="primary" disabled={busy}>{signup ? "Create account" : "Log in"}</button>
          <button type="button" className="link" onClick={() => { setSignup(!signup); setError(""); }}>
            {signup ? "I already have an account" : "Create an account"}
          </button>
        </form>
      </div>

      <footer className="meta">MCP endpoint: <code>/mcp</code></footer>
    </main>
  );
}
