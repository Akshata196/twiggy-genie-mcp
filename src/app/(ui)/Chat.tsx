"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Offered } from "../../agent/dishes";
import type { GenieEvent } from "../../agent/genie";
import { AddControl } from "./AddControl";
import { Markdown } from "./Markdown";
import type { Shop } from "./shop";
import { useVoice, type VoiceLang } from "./voice";

interface Step {
  name: string;
  args: unknown;
  done: boolean;
  ok: boolean;
  data: any;
}

interface Message {
  role: "user" | "assistant";
  text: string;
  steps: Step[];
  cards?: Offered[];
  error?: string;
}

const LABELS: Record<string, string> = {
  search_restaurants: "Searched restaurants",
  get_menu: "Read the menu",
  add_to_cart: "Updated the cart",
  view_cart: "Checked the cart",
  preview_order: "Previewed the order",
  place_order: "Placed the order",
  track_order: "Tracked the order",
  cancel_order: "Cancelled the order",
};

const readable = (code: string) => code.replaceAll("_", " ").toLowerCase();

/** A few words on how the tool went. The full input and output are inside the row. */
function summary(step: Step): string {
  if (!step.done) return "working…";
  if (!step.ok) return step.data?.error?.code ? readable(step.data.error.code) : "failed";
  const d = step.data;
  if (d?.restaurants) return `${d.restaurants.length} restaurants`;
  if (d?.dishes) return `${d.dishes.length} dishes`;
  if (d?.confirmation_id) return `total ₹${d.summary?.total}`;
  if (d?.order) return readable(d.status ?? d.order.status);
  if (typeof d?.total === "number") return `cart ₹${d.total}`;
  return d?.status ? readable(d.status) : "done";
}

function Mark({ step }: { step: Step }) {
  if (!step.done) return <span className="muted">…</span>;
  return step.ok ? <span className="good">✓</span> : <span className="error">✗</span>;
}

/** All tool calls of one reply, folded into one line that shows the latest one. */
function Steps({ steps }: { steps: Step[] }) {
  const last = steps[steps.length - 1];
  return (
    <details className="steps">
      <summary>
        <Mark step={last} /> {LABELS[last.name] ?? last.name} <span className="muted">· {summary(last)}{steps.length > 1 && ` · ${steps.length} steps`}</span>
      </summary>
      {steps.map((s, n) => (
        <details key={n} className="step">
          <summary>
            <Mark step={s} /> {LABELS[s.name] ?? s.name} <span className="muted">· {summary(s)}</span>
          </summary>
          <p className="muted small">{s.name} input</p>
          <pre>{JSON.stringify(s.args, null, 2)}</pre>
          {s.done && (
            <>
              <p className="muted small">Result</p>
              <pre>{JSON.stringify(s.data, null, 2)}</pre>
            </>
          )}
        </details>
      ))}
    </details>
  );
}

/** The dishes the reply is about (chosen by the server), each with Add or a stepper. */
function DishCards({ dishes, shop }: { dishes: Offered[]; shop: Shop }) {
  return (
    <div className="dish-cards">
      {dishes.map(({ avoid_allergens, diet, budget, ...d }) => (
        <div key={d.dish_id} className="card dish-card">
          <strong>{d.name}</strong>
          <span className="muted small">{d.restaurant}</span>
          <span className="small">₹{d.price}{d.eta_minutes !== null && ` · ${d.eta_minutes} min`}</span>
          <AddControl shop={shop} dish={d} limits={{ avoid_allergens, diet, budget }} />
        </div>
      ))}
    </div>
  );
}

/** What to tell the user when the chat request itself is refused. */
function chatError(status: number, error?: { code?: string; message?: string }): string {
  if (error?.code === "RATE_LIMITED") return "Today's chat limit is used up. Your cart and checkout still work from the Cart panel.";
  if (status === 401) return "Your session ended. Please reload the page and log in again.";
  if (status >= 500) return "Genie is having trouble right now. Please try again in a minute.";
  return error?.message ?? "Genie could not take that message. Please try again.";
}

const EXAMPLES = [
  "Order something spicy under ₹300, no peanuts",
  "Kuch teekha veg dikhao, 300 ke andar",
  "I want a dessert under ₹150",
  "Where is my order?",
];

interface Props {
  hidden: boolean;
  onToolResult: (name: string, ok: boolean, data: any) => void;
  onTurnStart: () => void;
  onTurnEnd: (failed: boolean) => void;
  shop: Shop;
}

export function Chat({ hidden, onToolResult, onTurnStart, onTurnEnd, shop }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const conversationId = useRef<string | undefined>(undefined);
  const end = useRef<HTMLDivElement>(null);
  const voice = useVoice((heard) => setDraft((d) => (d ? `${d} ${heard}` : heard).slice(0, 1000)));

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [messages]);

  /** Changes the last message, which is the reply being streamed. */
  const patchReply = (change: (m: Message) => Message) => setMessages((all) => [...all.slice(0, -1), change(all[all.length - 1])]);

  function handle(event: GenieEvent) {
    if (event.type === "conversation") conversationId.current = event.id;
    if (event.type === "text") patchReply((m) => ({ ...m, text: m.text + event.delta }));
    if (event.type === "tool_call") {
      patchReply((m) => ({ ...m, steps: [...m.steps, { name: event.name, args: event.args, done: false, ok: false, data: null }] }));
    }
    if (event.type === "tool_result") {
      patchReply((m) => {
        const i = m.steps.findIndex((s) => !s.done && s.name === event.name);
        return { ...m, steps: m.steps.map((s, n) => (n === i ? { ...s, done: true, ok: event.ok, data: event.data } : s)) };
      });
      onToolResult(event.name, event.ok, event.data);
    }
    if (event.type === "cards") patchReply((m) => ({ ...m, cards: event.dishes }));
    if (event.type === "error") patchReply((m) => ({ ...m, error: event.message }));
  }

  async function send(text: string) {
    if (!text.trim() || busy) return;
    voice.quiet();
    let reply = "";
    setBusy(true);
    onTurnStart();
    let failed = true; // until the server says "done"
    setDraft("");
    setMessages((all) => [...all, { role: "user", text, steps: [] }, { role: "assistant", text: "", steps: [] }]);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: text, conversation_id: conversationId.current }),
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => null);
        patchReply((m) => ({ ...m, error: chatError(res.status, data?.error) }));
      } else {
        // Server-sent events: each one is "data: {json}" followed by a blank line.
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const chunks = buffer.split("\n\n");
          buffer = chunks.pop()!;
          for (const chunk of chunks) {
            if (!chunk.startsWith("data: ")) continue;
            const event: GenieEvent = JSON.parse(chunk.slice(6));
            if (event.type === "done") failed = false;
            if (event.type === "text") reply += event.delta;
            handle(event);
          }
        }
      }
    } catch {
      patchReply((m) => ({ ...m, error: "The connection dropped. Check your cart and latest order before trying again." }));
    }
    voice.speak(reply);
    setBusy(false);
    onTurnEnd(failed);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    send(draft);
  }

  return (
    <section className="card chat" hidden={hidden}>
      <div className="messages" aria-live="polite">
        {messages.length === 0 && (
          <div className="empty">
            <h2>What would you like to eat?</h2>
            <p>Ask in English or Hinglish.</p>
            <div className="examples">
              {EXAMPLES.map((s) => (
                <button key={s} className="chip" onClick={() => send(s)}>{s}</button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`message ${m.role}`}>
            {m.steps.length > 0 && <Steps steps={m.steps} />}
            {/* Model output is never rendered as HTML. Markdown builds plain React elements. */}
            {m.text && <div className="bubble">{m.role === "user" ? m.text : <Markdown text={m.text} />}</div>}
            {m.cards && <DishCards dishes={m.cards} shop={shop} />}
            {m.error && <p className="alert" role="alert">{m.error}</p>}
            {busy && i === messages.length - 1 && !m.text && !m.error && (
              <div className="typing" role="status" aria-label="Genie is typing"><span /><span /><span /></div>
            )}
          </div>
        ))}
        <div ref={end} />
      </div>
      {voice.error && <p className="alert" role="alert">{voice.error}</p>}
      {(voice.canListen || voice.canSpeak) && (
        <div className="voice-bar">
          <select aria-label="Voice language" value={voice.lang} onChange={(e) => voice.setLang(e.target.value as VoiceLang)}>
            <option value="en-IN">English (India)</option>
            <option value="hi-IN">Hindi</option>
          </select>
          {voice.canSpeak && (
            <label>
              <input type="checkbox" checked={voice.readAloud} onChange={(e) => voice.toggleReadAloud(e.target.checked)} /> Read replies aloud
            </label>
          )}
        </div>
      )}
      <form className="composer" onSubmit={submit}>
        <label htmlFor="message" className="sr-only">Message</label>
        <input id="message" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={1000} placeholder="e.g. paneer under ₹300" autoComplete="off" />
        {voice.canListen && (
          <button type="button" onClick={voice.toggleMic} aria-pressed={voice.listening} aria-label={voice.listening ? "Stop listening" : "Speak your message"}>
            {voice.listening ? "⏹" : "🎤"}
          </button>
        )}
        <button className="primary" disabled={busy || !draft.trim()}>Send</button>
      </form>
    </section>
  );
}
