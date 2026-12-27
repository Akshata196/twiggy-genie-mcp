import type { ReactNode } from "react";

/** **bold** only. Everything else stays plain text, so React escapes it. */
function inline(text: string): ReactNode[] {
  // With a capture group, split() puts the bold parts at the odd positions.
  return text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));
}

/** A tiny renderer for model replies: paragraphs, line breaks, lists and bold. No HTML is ever injected. */
export function Markdown({ text }: { text: string }) {
  const blocks: { kind: "p" | "ul" | "ol"; start: number; lines: string[] }[] = [];
  let gap = true; // a blank line ends the current block
  for (const line of text.split("\n")) {
    if (!line.trim()) {
      gap = true;
      continue;
    }
    const bullet = line.match(/^\s*[-*•]\s+(.*)/);
    const numbered = line.match(/^\s*(\d+)[.)]\s+(.*)/);
    const kind = bullet ? "ul" : numbered ? "ol" : "p";
    const content = bullet ? bullet[1] : numbered ? numbered[2] : line.replace(/^#+\s*/, "");
    const last = blocks[blocks.length - 1];
    if (!gap && last?.kind === kind) last.lines.push(content);
    // start keeps the model's numbering when a list is split by other text
    else blocks.push({ kind, start: numbered ? Number(numbered[1]) : 1, lines: [content] });
    gap = false;
  }

  return (
    <>
      {blocks.map((b, i) => {
        if (b.kind === "p") {
          return <p key={i}>{b.lines.map((l, n) => <span key={n}>{n > 0 && <br />}{inline(l)}</span>)}</p>;
        }
        const items = b.lines.map((l, n) => <li key={n}>{inline(l)}</li>);
        return b.kind === "ul" ? <ul key={i}>{items}</ul> : <ol key={i} start={b.start}>{items}</ol>;
      })}
    </>
  );
}
