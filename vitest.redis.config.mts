import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// `npm run test:redis`: the save script against a real Redis. Kept apart so that `npm run test` needs no service.
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["tests/redis/**/*.test.ts"],
    testTimeout: 20_000,
  },
});
