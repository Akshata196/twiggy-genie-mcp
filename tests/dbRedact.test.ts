import { describe, it, expect, vi, afterEach } from "vitest";
import util from "node:util";
import { redactSecrets, scrubError } from "../src/db/redact";
import { closePool, getPool } from "../src/db/client";

// These tests never touch a real database. They use a made-up password and check it never shows up.
const SECRET = "FAKE-pw-9f8e7d6c";

describe("redactSecrets", () => {
  it("hides the password in connection strings, key/value pairs, bearer tokens and Neon-style passwords", () => {
    const text = [
      `postgresql://someone:${SECRET}@ep-cool-name.example.neon.tech/db?sslmode=require`,
      `{ user: 'someone', password: '${SECRET}', host: 'h' }`,
      `password=${SECRET}`,
      `Authorization: Bearer ${SECRET}abcDEF`,
      `npg_${SECRET.replace(/-/g, "")}`,
    ].join("\n");
    const out = redactSecrets(text);
    expect(out).not.toContain(SECRET);
    expect(out).not.toContain(SECRET.replace(/-/g, ""));
    expect(out).toContain("ep-cool-name.example.neon.tech"); // the host is not a secret and stays useful
    expect(out).toContain("[redacted]");
  });

  it("leaves ordinary text alone", () => {
    expect(redactSecrets("Connection terminated unexpectedly")).toBe("Connection terminated unexpectedly");
  });
});

describe("scrubError", () => {
  it("removes the attached client object and redacts the message and stack", () => {
    const err: any = new Error(`could not connect to postgresql://u:${SECRET}@host/db`);
    err.client = { connectionParameters: { password: SECRET } };
    scrubError(err);
    expect(err.client).toBeUndefined();
    expect(err.message).not.toContain(SECRET);
    expect(String(err.stack)).not.toContain(SECRET);
    expect(util.inspect(err, { depth: 6 })).not.toContain(SECRET);
  });

  it("accepts things that are not errors", () => {
    expect(scrubError("text")).toBe("text");
    expect(scrubError(null)).toBeNull();
  });
});

describe("the pool", () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    delete process.env.DATABASE_URL;
    await closePool();
  });

  it("does not crash on a pool error event, and logs nothing secret (this used to throw with the client attached)", () => {
    process.env.DATABASE_URL = `postgresql://someone:${SECRET}@localhost:1/db`;
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const pool = getPool();
    const err: any = new Error("Connection terminated unexpectedly");
    err.client = { connectionParameters: { password: SECRET } };
    expect(() => pool.emit("error", err, err.client)).not.toThrow();
    expect(logged).toHaveBeenCalled();
    expect(util.inspect(logged.mock.calls, { depth: 6 })).not.toContain(SECRET);
  });

  it("a failed connection rejects with an error that carries no password", async () => {
    process.env.DATABASE_URL = `postgresql://someone:${SECRET}@localhost:1/db`;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = await getPool().query("select 1").then(() => null, (e) => e);
    expect(failure).not.toBeNull(); // the driver rejects with an ErrorEvent-like object here, not always an Error
    expect(util.inspect(failure, { depth: 6 })).not.toContain(SECRET);
  });
});
