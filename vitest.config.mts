import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

// Two projects (ARCHITECTURE.md §4):
// - unit: fast, pure tests in tests/*.test.ts, and component tests in tests/*.test.tsx (npm test)
// - db:   integration tests against a real Postgres in tests/db/** (npm run test:db)
export default defineConfig({
  resolve: {
    alias: {
      "@": root,
      // `server-only` throws outside a React Server Components build. Next.js
      // handles it itself; tests run lib/db/ directly in Node, so they get an
      // empty module. tests/server-only.test.ts checks every lib/db/ file still
      // imports it.
      "server-only": `${root}tests/helpers/server-only.ts`,
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "node",
          include: ["tests/*.test.{ts,tsx}"],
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
