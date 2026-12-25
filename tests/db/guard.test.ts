import { describe, it, expect } from "vitest";
import { checkTestDatabaseEnv } from "./guard";

const PROD = "postgresql://user:pw@ep-main-123.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";
const BRANCH = "postgresql://user:pw@ep-branch-456.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";

describe("test database guard", () => {
  it("refuses when TEST_DATABASE_URL is missing", () => {
    expect(() => checkTestDatabaseEnv({ DATABASE_URL: PROD })).toThrow(/TEST_DATABASE_URL is not set/);
  });
  it("refuses when TEST_DATABASE_URL is blank", () => {
    expect(() => checkTestDatabaseEnv({ DATABASE_URL: PROD, TEST_DATABASE_URL: "   " })).toThrow(/not set/);
  });
  it("refuses when it equals DATABASE_URL", () => {
    expect(() => checkTestDatabaseEnv({ DATABASE_URL: PROD, TEST_DATABASE_URL: PROD })).toThrow(/same database/);
  });
  it("refuses the same database written differently (pooler host, other options)", () => {
    const pooled = "postgresql://user:pw@ep-main-123-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require";
    expect(() => checkTestDatabaseEnv({ DATABASE_URL: PROD, TEST_DATABASE_URL: pooled })).toThrow(/same database/);
  });
  it("refuses a value that is not a URL", () => {
    expect(() => checkTestDatabaseEnv({ DATABASE_URL: PROD, TEST_DATABASE_URL: "not a url" })).toThrow(/not a valid/);
  });
  it("accepts a different branch", () => {
    expect(checkTestDatabaseEnv({ DATABASE_URL: PROD, TEST_DATABASE_URL: BRANCH })).toBe(BRANCH);
  });
  it("the refusal message tells the reader how to create the branch but never prints the URLs", () => {
    try {
      checkTestDatabaseEnv({ DATABASE_URL: PROD, TEST_DATABASE_URL: PROD });
    } catch (e) {
      const m = (e as Error).message;
      expect(m).toMatch(/Create branch/);
      expect(m).not.toContain("pw@");
    }
  });
});
