import nextVitals from "eslint-config-next/core-web-vitals";

const eslintConfig = [
  { ignores: [".next/**", "node_modules/**", "dist/**", "coverage/**", "next-env.d.ts"] },
  ...nextVitals,
  // A function that needs more branches than this is two functions.
  { files: ["src/**/*.{ts,tsx}"], rules: { complexity: ["error", 10] } },
];

export default eslintConfig;
