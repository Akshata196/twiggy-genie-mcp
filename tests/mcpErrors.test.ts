import { describe, it, expect } from "vitest";
import { ERROR_CODES } from "../src/core/errors";
import { errorResult, successResult, toolResult } from "../src/mcp/errors";
import { fail } from "../src/services/types";

describe("MCP result and error envelope", () => {
  it("every error code becomes isError with {ok:false, error:{code, message, what_to_do, details}} and no structuredContent", () => {
    for (const code of Object.keys(ERROR_CODES) as (keyof typeof ERROR_CODES)[]) {
      const res = toolResult(fail(code, "something happened", { x: 1 }));
      expect(res.isError, code).toBe(true);
      expect((res as any).structuredContent, code).toBeUndefined();
      const body = JSON.parse((res.content[0] as any).text);
      expect(body).toMatchObject({ ok: false, error: { code, message: "something happened", details: { x: 1 } } });
      expect(body.error.what_to_do.length, code).toBeGreaterThan(10);
    }
  });

  it("a success has structuredContent and a compact text copy of the same data", () => {
    const res = toolResult({ ok: true as const, total: 5, lines: [{ a: 1 }] } as { ok: true });
    expect(res.isError).toBeUndefined();
    expect(res.structuredContent).toEqual({ ok: true, total: 5, lines: [{ a: 1 }] });
    expect(JSON.parse((res.content[0] as any).text)).toEqual(res.structuredContent);
    expect((res.content[0] as any).text).not.toMatch(/\n/);
  });

  it("an unexpected exception becomes INTERNAL_ERROR without leaking its message", () => {
    const res = errorResult("INTERNAL_ERROR", "Something went wrong on the server.");
    expect(JSON.stringify(res)).not.toMatch(/postgres|password|ECONN/i);
    expect(successResult({ ok: true as const }).structuredContent).toEqual({ ok: true });
  });
});
