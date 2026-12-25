import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { makeError, type ErrorCode } from "../core/errors";
import type { Result } from "../services/types";

// How a service result becomes an MCP tool result.
// Success: structuredContent (matches the tool's outputSchema) plus the same data as compact text.
// Failure: isError:true and the envelope {ok:false, error:{code, message, what_to_do, details}} as text.
// Failures carry no structuredContent: clients check structuredContent against the outputSchema,
// and an error envelope would not match it.

export function successResult<T extends { ok: true }>(data: T): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data as Record<string, unknown> };
}

export function errorResult(code: ErrorCode, message: string, details: Record<string, unknown> = {}): CallToolResult {
  const body = { ok: false, error: makeError(code, message, details) };
  return { isError: true, content: [{ type: "text", text: JSON.stringify(body) }] };
}

export function toolResult(result: Result<object>): CallToolResult {
  if (result.ok) return successResult(result);
  const { code, message, details } = result.error;
  const body = { ok: false, error: { code, message, what_to_do: result.error.what_to_do, details } };
  return { isError: true, content: [{ type: "text", text: JSON.stringify(body) }] };
}
