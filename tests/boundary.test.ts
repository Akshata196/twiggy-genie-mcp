import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

// PLAN 2.2: src/mcp/**, src/app/api/** and src/agent/** call services only. They must not import db/ or
// core/guardrails, so REST and MCP cannot drift apart.
const SRC = path.resolve(import.meta.dirname, "../src");

function specifiers(source: string): string[] {
  const out: string[] = [];
  const re = /(?:from|import)\s*\(?\s*["']([^"']+)["']/g;
  for (let m = re.exec(source); m; m = re.exec(source)) out.push(m[1]);
  return out;
}

/** Path of an import relative to src, or null for packages. */
function resolveInSrc(fromFile: string, spec: string): string | null {
  if (spec.startsWith("@/")) return spec.slice(2);
  if (spec.startsWith(".")) return path.relative(SRC, path.resolve(path.dirname(fromFile), spec)).split(path.sep).join("/");
  return null;
}

export function forbidden(fromFile: string, source: string): string[] {
  return specifiers(source).filter((spec) => {
    const target = resolveInSrc(fromFile, spec);
    return target !== null && (target === "db" || target.startsWith("db/") || target === "core/guardrails");
  });
}

function filesUnder(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? filesUnder(p) : /\.tsx?$/.test(e.name) ? [p] : [];
  });
}

describe("import boundary checker (self-test)", () => {
  const f = path.join(SRC, "mcp/x.ts");
  it("catches @/ and relative imports of db and guardrails", () => {
    expect(forbidden(f, `import { q } from "@/db/client";`)).toEqual(["@/db/client"]);
    expect(forbidden(f, `import { q } from "../db/client";`)).toEqual(["../db/client"]);
    expect(forbidden(f, `import { checkCart } from "../core/guardrails";`)).toEqual(["../core/guardrails"]);
    expect(forbidden(f, `const m = await import("@/core/guardrails");`)).toEqual(["@/core/guardrails"]);
  });
  it("allows services, other core files and packages", () => {
    expect(forbidden(f, `import { a } from "../services/cart"; import { b } from "@/core/errors"; import z from "zod";`)).toEqual([]);
  });
});

describe("import boundary", () => {
  for (const dir of ["mcp", "app/api", "agent"]) {
    it(`src/${dir} never imports db/ or core/guardrails`, () => {
      const files = filesUnder(path.join(SRC, dir));
      expect(files.length).toBeGreaterThan(0);
      const bad = files.flatMap((file) => forbidden(file, fs.readFileSync(file, "utf8")).map((s) => `${path.relative(SRC, file)} imports ${s}`));
      expect(bad).toEqual([]);
    });
  }
});
