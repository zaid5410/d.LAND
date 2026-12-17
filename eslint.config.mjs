import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Dependency rules from ARCHITECTURE.md §5.
const reactAndNext = {
  group: ["react", "react/**", "react-dom", "react-dom/**", "next", "next/**"],
  message: "lib/ layers 1–3 are pure: no React or Next.js (ARCHITECTURE.md §5).",
};
// Matches @/lib/db and relative paths at any depth (./db, ../db, ../../lib/db, ...).
const dbLayer = {
  regex: "^(@/lib/|(\\.{1,2}/)+(lib/)?)db(/.*)?$",
  message: "Only routes may call lib/db/ (ARCHITECTURE.md §5).",
};
const dbDriver = {
  group: ["pg", "pg/**", "server-only"],
  message: "lib/ layers 1–3 are pure: database code belongs in lib/db/ (ARCHITECTURE.md §5).",
};
const engineOrViewModel = {
  regex: "^(@/lib/|(\\.\\./)+(lib/)?)(decision-engine|config|portfolio|filters|actions|format|map)(/.*)?$",
  message:
    "lib/db/ may import types and validation only, never the engine or view-model (ARCHITECTURE.md §5).",
};

// The server-only auth layer (ARCHITECTURE.md §10.6, ticket 21): it reads
// cookies (Next.js), memoises per request (React) and looks sessions up in
// lib/db/. Every other file in lib/auth/ is pure.
const authServerFiles = ["lib/auth/session.ts", "lib/auth/accounts.ts"];
// The land record source the app uses (ticket 44, §10.10): server-only, so the
// records never reach a browser bundle. It has no React, Next.js or database.
const landRecordServerFiles = ["lib/land-records/server.ts"];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Layers 1–3: types, validation, engine, config and view-model.
    files: ["lib/**/*.{ts,tsx}"],
    ignores: ["lib/db/**", ...authServerFiles, ...landRecordServerFiles],
    rules: {
      "no-restricted-imports": ["error", { patterns: [reactAndNext, dbLayer, dbDriver] }],
    },
  },
  {
    // Layer 0: persistence.
    files: ["lib/db/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [engineOrViewModel] }],
    },
  },
  {
    // Server-only auth: may use Next.js, React and lib/db/, but never the
    // engine or view-model.
    files: authServerFiles,
    rules: {
      "no-restricted-imports": ["error", { patterns: [engineOrViewModel] }],
    },
  },
  {
    // Server-only land record source: may import "server-only", but never
    // React, Next.js, lib/db/ or the database driver.
    files: landRecordServerFiles,
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [reactAndNext, dbLayer, { group: ["pg", "pg/**"], message: dbDriver.message }] },
      ],
    },
  },
  {
    // Layer 4: components receive data as props and never query the database.
    files: ["components/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [dbLayer] }],
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);

export default eslintConfig;
