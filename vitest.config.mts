import { configDefaults, defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // These need a Redis: `npm run test:redis`.
    exclude: [...configDefaults.exclude, "tests/redis/**"],
    // The first test of a file also loads the app's code, which takes several seconds on a small or busy machine.
    testTimeout: 20_000,
  },
});
