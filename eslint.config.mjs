import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Public queries and mutations check the workspace in the caller's token, see convex/functions.ts.
    files: ["convex/*.ts"],
    ignores: ["convex/functions.ts", "convex/*.test.ts"],
    rules: {
      "no-restricted-imports": ["error", { paths: [{ name: "./_generated/server", importNames: ["query", "mutation"], message: "Import it from ./functions, which checks the caller's workspace membership." }] }],
    },
  },
  {
    files: ["src/**/*.ts"],
    rules: {
      "no-restricted-syntax": ["error", { selector: "CallExpression[callee.name='fetch'] CallExpression[callee.name='chatUrl']", message: "Use customerFetch for an address a customer typed." }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Generated Convex bindings carry their own disable header.
    "convex/_generated/**",
    "convex/betterAuth/_generated/**",
  ]),
]);

export default eslintConfig;
