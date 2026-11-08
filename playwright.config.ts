import { defineConfig, devices } from "@playwright/test";

const python =
  process.platform === "win32"
    ? ".venv\\Scripts\\python.exe"
    : ".venv/bin/python";
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: "http://127.0.0.1:5174",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: `${python} -m tests.serve_e2e`,
      cwd: "./backend",
      url: "http://127.0.0.1:8011/api/v1/health",
      reuseExistingServer: false,
      timeout: 90000,
    },
    {
      command: `${npm} run dev --workspace frontend -- --port 5174`,
      url: "http://127.0.0.1:5174",
      env: { RAHMA_API_PROXY_TARGET: "http://127.0.0.1:8011" },
      reuseExistingServer: false,
      timeout: 90000,
    },
  ],
});
