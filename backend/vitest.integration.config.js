import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    setupFiles: ["./tests/setup.js"],
    include: ["tests/integration/**/*.test.js"],
    testTimeout: 60000,
    hookTimeout: 120000,
    fileParallelism: false,
    clearMocks: true,
    restoreMocks: true,
  },
});
