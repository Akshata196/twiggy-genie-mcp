import { isClearYes } from "./yes";

// PLAN 2.6: place_order is unlocked by code, never by the model. Pure functions; the state lives in Postgres.
export interface GateState {
  confirmationId: string | null; // the preview waiting for a yes
  confirmTotal: number | null; // set only when a second yes is needed for this exact total
  shown: boolean; // has the user been sent the reply that asks for this yes?
}

export const EMPTY_GATE: GateState = { confirmationId: null, confirmTotal: null, shown: false };

/** The arguments place_order must be called with in this turn, or null if it stays locked. */
export function placeArgs(state: GateState, userMessage: string): { confirmation_id: string; confirm_total?: number } | null {
  if (!state.confirmationId || !state.shown || !isClearYes(userMessage)) return null;
  return { confirmation_id: state.confirmationId, ...(state.confirmTotal === null ? {} : { confirm_total: state.confirmTotal }) };
}

export function applyToolResult(state: GateState, tool: string, ok: boolean, data: any): GateState {
  if (tool === "preview_order" && ok) return { confirmationId: data.confirmation_id, confirmTotal: null, shown: false };
  if (tool === "add_to_cart" && ok) return EMPTY_GATE;
  if (tool === "place_order") {
    if (!ok && data?.error?.code === "SECOND_CONFIRMATION_REQUIRED") {
      return { confirmationId: data.error.details.confirmation_id, confirmTotal: data.error.details.total, shown: false };
    }
    return EMPTY_GATE;
  }
  return state;
}

export function markShown(state: GateState): GateState {
  return state.confirmationId ? { ...state, shown: true } : state;
}
