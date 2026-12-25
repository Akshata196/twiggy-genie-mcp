// Order simulator (PLAN 2.9). Nothing runs in the background: the status is a function of
// "seconds since placed_at", so it is right after a restart and needs no timers.

export type OrderStatus = "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";

export interface SimOffsets {
  accepted: number;
  preparing: number;
  out_for_delivery: number;
  delivered: number;
}

export const DEFAULT_OFFSETS: SimOffsets = { accepted: 30, preparing: 120, out_for_delivery: 240, delivered: 420 };

/** Offsets from SIM_* settings. Anything unreadable or out of order falls back to the defaults. */
export function simOffsets(env: Record<string, string | undefined> = process.env): SimOffsets {
  const read = (name: string, fallback: number) => {
    const raw = env[name];
    if (raw === undefined || raw === "") return fallback;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : NaN;
  };
  const o: SimOffsets = {
    accepted: read("SIM_ACCEPTED_S", DEFAULT_OFFSETS.accepted),
    preparing: read("SIM_PREPARING_S", DEFAULT_OFFSETS.preparing),
    out_for_delivery: read("SIM_OUT_FOR_DELIVERY_S", DEFAULT_OFFSETS.out_for_delivery),
    delivered: read("SIM_DELIVERED_S", DEFAULT_OFFSETS.delivered),
  };
  const valid = Object.values(o).every(Number.isFinite) && 0 < o.accepted && o.accepted < o.preparing && o.preparing < o.out_for_delivery && o.out_for_delivery < o.delivered;
  return valid ? o : { ...DEFAULT_OFFSETS };
}

/** Stages in order with the second at which each one starts. */
function timeline(o: SimOffsets): { status: Exclude<OrderStatus, "CANCELLED">; offset_s: number }[] {
  return [
    { status: "PLACED", offset_s: 0 },
    { status: "ACCEPTED", offset_s: o.accepted },
    { status: "PREPARING", offset_s: o.preparing },
    { status: "OUT_FOR_DELIVERY", offset_s: o.out_for_delivery },
    { status: "DELIVERED", offset_s: o.delivered },
  ];
}

/** Every stage reached after `elapsed` seconds, so history can be filled in after a long gap. */
export function stagesReached(elapsed: number, o: SimOffsets) {
  return timeline(o).filter((s) => elapsed >= s.offset_s);
}

export function stageAt(elapsed: number, o: SimOffsets): Exclude<OrderStatus, "CANCELLED"> {
  const reached = stagesReached(elapsed, o);
  return reached.length > 0 ? reached[reached.length - 1].status : "PLACED";
}

/** Seconds until the next stage starts, or null once DELIVERED. */
export function nextStatusInSeconds(elapsed: number, o: SimOffsets): number | null {
  const next = timeline(o).find((s) => s.offset_s > elapsed);
  return next ? Math.ceil(next.offset_s - elapsed) : null;
}

/** Cancelling is allowed only in PLACED and ACCEPTED, which is before PREPARING starts. */
export function canCancel(elapsed: number, o: SimOffsets): boolean {
  return elapsed < o.preparing;
}
