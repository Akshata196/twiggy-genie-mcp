import { neonConfig, Pool, type PoolClient } from "@neondatabase/serverless";
import ws from "ws";
import { describeError, scrubError } from "./redact";

// Node's built-in WebSocket cannot complete Neon's handshake, so Pool (needed for transactions) uses the ws package.
neonConfig.webSocketConstructor = ws;

// One connection pool per process. The URL is read when first needed, so tests can point
// DATABASE_URL at the test branch before any query runs.
let pool: Pool | undefined;
let poolUrl: string | undefined;

export function getPool(): Pool {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  if (!pool || poolUrl !== url) {
    void pool?.end();
    pool = new Pool({ connectionString: url });
    // A dropped idle connection emits "error" on the pool. With no listener Node throws it, and the
    // error carries the client object (with the password). The pool discards the dead connection by
    // itself, so all we do is log one redacted line.
    pool.on("error", (err: Error) => console.error("database pool error:", describeError(err)));
    poolUrl = url;
  }
  return pool;
}

export async function closePool(): Promise<void> {
  const p = pool;
  pool = undefined;
  poolUrl = undefined;
  await p?.end();
}

/** Anything with .query(): the pool or one connection inside a transaction. */
export interface Queryable {
  query<R = Record<string, any>>(sql: string, params?: unknown[]): Promise<{ rows: R[]; rowCount: number | null }>;
}

/** Runs fn inside BEGIN/COMMIT. Any thrown error rolls everything back. */
export async function withTx<T>(fn: (db: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect().catch((err) => {
    throw scrubError(err);
  });
  // Same reason as the pool listener: a connection that drops between two queries must not throw uncaught.
  const onClientError = (err: unknown) => console.error("database connection error:", describeError(err));
  client.on("error", onClientError);
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {
      // the connection is already broken; the original error is the useful one
    }
    throw scrubError(err);
  } finally {
    client.off("error", onClientError);
    client.release();
  }
}
