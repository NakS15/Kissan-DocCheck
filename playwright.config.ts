import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "playwright/test";

const storageDir = join(tmpdir(), `doccheck-e2e-${process.pid}`);
process.env.DOCHECK_E2E_STORAGE_DIR = storageDir;
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3100";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  globalSetup: "./e2e/globalSetup.ts",
  globalTeardown: "./e2e/globalTeardown.ts",
  use: {
    baseURL,
    headless: true,
    trace: "retain-on-failure",
  },
  ...(process.env.PLAYWRIGHT_BASE_URL
    ? {}
    : {
        webServer: {
          command: "npm run dev -- --hostname 127.0.0.1 --port 3100",
          url: `${baseURL}/login`,
          reuseExistingServer: false,
          timeout: 120_000,
          env: {
            AUTH_SECRET: process.env.AUTH_SECRET ?? "doccheck-e2e-auth-secret-not-for-production",
            FILE_ENCRYPTION_KEY: process.env.FILE_ENCRYPTION_KEY ??
              "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
            FILE_STORAGE_DIR: storageDir,
            DOCHECK_AI_PROVIDER: "mock",
          },
        },
      }),
});
