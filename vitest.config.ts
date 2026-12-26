import { defineConfig } from "vitest/config";
import path from "node:path";
import { scrubError } from "./src/db/redact";

export default defineConfig({
  test: {
    testTimeout: 30_000, // database tests talk to Neon over the network
    hookTimeout: 60_000,
    // Safety net: anything still unhandled is cleaned before the runner prints it.
    onUnhandledError: (error) => {
      scrubError(error);
    },
  },
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
});
