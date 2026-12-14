const tseslint = require("typescript-eslint");

module.exports = [
  {
    ignores: ["node_modules/**", "android/**", ".expo/**", "dist/**"],
  },
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
    },
    rules: {
      "no-empty": "warn",
    },
  },
];
