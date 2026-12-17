import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["node_modules", "dist", "dist-cli", "trash", ".claude", "scripts/*.mjs"] },
  ...tseslint.configs.recommended,
  {
    files: ["**/*.ts"],
    languageOptions: { parserOptions: { tsconfigRootDir: import.meta.dirname } },
    rules: {
      "max-lines": ["error", { max: 220, skipBlankLines: true, skipComments: true }],
      "max-params": ["error", 4],
      "no-console": "error",
      "@typescript-eslint/no-explicit-any": "error",
      "no-restricted-imports": ["error", { patterns: ["node:*", "hono", "hono/*", "zod"] }],
    },
  },
  { files: ["cli/**/*.ts"], rules: { "no-restricted-imports": "off" } },
  { files: ["test/**/*.ts"], rules: { "no-console": "off", "no-restricted-imports": "off" } },
);
