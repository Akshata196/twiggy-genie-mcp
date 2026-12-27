"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { GenieEvent } from "../../agent/genie";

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
  error?: string;
}

/** One line that says what the tool did. The full input and output are inside the row. */
function summary(step: Step): string {
  if (!step.done) return "running…";
  if (!step.ok) return step.data?.error?.code ?? "failed";
  const d = step.data;
  if (d?.restaurants) return `${d.restaurants.length} restaurants`;
  if (d?.dishes) return `${d.dishes.length} dishes`;
  if (d?.confirmation_id) return `total ₹${d.summary?.total}`;
  if (d?.order) return d.status ?? d.order.status;
  if (typeof d?.total === "number") return `cart ₹${d.total}`;
  return d?.status ?? "done";
}

interface Props {
  hidden: boolean;
  onToolResult: (name: string, ok: boolean, data: any) => void;
  onTurnStart: () => void;
  onTurnEnd: (failed: boolean) => void;
}

export function Chat({ hidden, onToolResult, onTurnStart, onTurnEnd }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const conversationId = useRef<string | undefined>(undefined);
  const end = useRef<HTMLDivElement>(null);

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
    if (event.type === "error") patchReply((m) => ({ ...m, error: event.message }));
  }

  async function send(text: string) {
    if (!text.trim() || busy) return;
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
        patchReply((m) => ({ ...m, error: data?.error?.message ?? "The chat request failed." }));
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
            handle(event);
          }
        }
      }
    } catch {
      patchReply((m) => ({ ...m, error: "The connection dropped. Check the cart before trying again." }));
    }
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
            <p>Ask in English or Hinglish.</p>
            {["Order something spicy under ₹300, no peanuts", "Kuch spicy veg dikhao 300 ke andar"].map((s) => (
              <button key={s} className="chip" onClick={() => send(s)}>{s}</button>
            ))}
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`message ${m.role}`}>
            {m.steps.map((s, n) => (
              <details key={n} className="step">
                <summary>
                  <span className={!s.done ? "muted" : s.ok ? "good" : "error"}>{!s.done ? "…" : s.ok ? "✓" : "✗"}</span>{" "}
                  <code>{s.name}</code> <span className="muted">{summary(s)}</span>
                </summary>
                <p className="muted small">Input</p>
                <pre>{JSON.stringify(s.args, null, 2)}</pre>
                {s.done && (
                  <>
                    <p className="muted small">Result</p>
                    <pre>{JSON.stringify(s.data, null, 2)}</pre>
                  </>
                )}
              </details>
            ))}
            {/* Plain text on purpose: model output is never rendered as HTML. */}
            {m.text && <div className="bubble">{m.text}</div>}
            {m.error && <p className="error">{m.error}</p>}
            {busy && i === messages.length - 1 && !m.text && !m.error && <p className="muted">Genie is working…</p>}
          </div>
        ))}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={submit}>
        <input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={1000} placeholder="What would you like to eat?" aria-label="Message" />
        <button className="primary" disabled={busy || !draft.trim()}>Send</button>
      </form>
    </section>
  );
}
