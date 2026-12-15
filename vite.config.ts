import { defineConfig } from "vitest/config";

export default defineConfig({
  // Relative asset URLs, so one build works locally and under a GitHub Pages subpath.
  base: "./",
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});
