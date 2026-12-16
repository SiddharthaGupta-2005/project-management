import fs from "fs";
import path from "path";
import { defineConfig } from "@playwright/test";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_URL = "http://localhost:5174";
const BACKEND_URL = "http://localhost:8100";

const chromePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const edgePath =
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const cachedChromium = path.join(
  process.env.LOCALAPPDATA || "",
  "ms-playwright",
  "chromium-1200",
  "chrome-win64",
  "chrome.exe"
);

let browserUse = {};
if (fs.existsSync(chromePath)) {
  browserUse = { channel: "chrome" };
} else if (fs.existsSync(edgePath)) {
  browserUse = { channel: "msedge" };
} else if (fs.existsSync(cachedChromium)) {
  browserUse = { launchOptions: { executablePath: cachedChromium } };
}

export default defineConfig({
  testDir: "./tests",
  timeout: 45000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: FRONTEND_URL,
    headless: true,
    trace: "retain-on-failure",
    ...browserUse,
  },
  webServer: [
    {
      command: "node start-backend-harness.mjs",
      cwd: __dirname,
      url: `${BACKEND_URL}/api/v1/healthcheck/`,
      timeout: 120000,
      reuseExistingServer: false,
      env: {
        AUTH_RATE_LIMIT_MAX: "200",
      },
    },
    {
      command: "npm run dev -- --port 5174 --strictPort",
      cwd: path.resolve(__dirname, "../frontend"),
      url: FRONTEND_URL,
      timeout: 60000,
      reuseExistingServer: false,
      env: {
        VITE_API_BASE_URL: `${BACKEND_URL}/api/v1`,
        VITE_ENABLE_DEMO: "true",
      },
    },
  ],
});
