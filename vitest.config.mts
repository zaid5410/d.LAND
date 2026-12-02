import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

// Two projects (ARCHITECTURE.md §4):
// - unit: fast, pure tests in tests/*.test.ts (npm test)
// - db:   integration tests against a real Postgres in tests/db/** (npm run test:db)
export default defineConfig({
  resolve: {
    alias: { "@": root },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "node",
          include: ["tests/*.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "db",
          environment: "node",
          include: ["tests/db/**/*.test.ts"],
          // Integration tests share one database, so run their files one at a time.
          fileParallelism: false,
        },
      },
    ],
  },
});
