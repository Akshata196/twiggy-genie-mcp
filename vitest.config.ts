import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: { testTimeout: 30_000, hookTimeout: 60_000 }, // database tests talk to Neon over the network
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
});
