import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { useTestDatabase, closeTestDatabase } from "./setup";
import { uniqueIp } from "./fixtures";
import { hitRateLimit, hashIp } from "../../src/services/rateLimit";

beforeAll(useTestDatabase);
afterAll(closeTestDatabase);

describe("rate limit counter in Postgres", () => {
  it("allows up to the limit, then blocks with a retry time", async () => {
    const key = `t:${uniqueIp()}`;
    const t = new Date("2026-12-25T10:00:10Z");
    for (let i = 1; i <= 3; i++) {
      const r = await hitRateLimit({ key, limit: 3, windowSeconds: 60, now: t });
      expect(r.allowed).toBe(true);
      expect(r.count).toBe(i);
    }
    const blocked = await hitRateLimit({ key, limit: 3, windowSeconds: 60, now: t });
    expect(blocked.allowed).toBe(false);
    expect(blocked.retry_after_seconds).toBe(50);
  });

  it("a new window starts a new count", async () => {
    const key = `t:${uniqueIp()}`;
    await hitRateLimit({ key, limit: 1, windowSeconds: 60, now: new Date("2026-12-25T10:00:10Z") });
    const next = await hitRateLimit({ key, limit: 1, windowSeconds: 60, now: new Date("2026-12-25T10:01:10Z") });
    expect(next.allowed).toBe(true);
  });

  it("is exact under parallel calls", async () => {
    const key = `t:${uniqueIp()}`;
    const t = new Date("2026-12-25T10:00:10Z");
    const rs = await Promise.all(Array.from({ length: 12 }, () => hitRateLimit({ key, limit: 5, windowSeconds: 60, now: t })));
    expect(rs.filter((r) => r.allowed).length).toBe(5);
  });

  it("keys are separate", async () => {
    const t = new Date("2026-12-25T10:00:10Z");
    const a = `t:${uniqueIp()}`;
    const b = `t:${uniqueIp()}`;
    await hitRateLimit({ key: a, limit: 1, windowSeconds: 60, now: t });
    expect((await hitRateLimit({ key: b, limit: 1, windowSeconds: 60, now: t })).allowed).toBe(true);
  });

  it("hashIp does not keep the raw address", () => {
    expect(hashIp("203.0.113.9")).not.toContain("203.0.113.9");
    expect(hashIp("203.0.113.9")).toBe(hashIp("203.0.113.9"));
  });
});
