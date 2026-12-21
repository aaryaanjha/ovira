// Lint rules: Next.js recommended set plus React hooks and Core Web Vitals checks.
// Run with: npm run lint (CI fails on errors, warnings are shown for review).
import nextVitals from "eslint-config-next/core-web-vitals";

const config = [
  ...nextVitals,
  { ignores: [".next/**", "node_modules/**", ".data/**", "twa/**", "public/**", "test-results/**", "playwright-report/**"] },
  {
    rules: {
      // The site uses plain links and its own <ResilientImage> with pre-sized WebP files on purpose.
      "@next/next/no-html-link-for-pages": "off",
      "@next/next/no-img-element": "off",
      // Typographic apostrophes and quotes in copy are fine.
      "react/no-unescaped-entities": "off",
      // Newer React Compiler checks: worth tidying over time, not release blockers.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/purity": "warn",
    },
  },
];

export default config;
