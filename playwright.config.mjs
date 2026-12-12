import { defineConfig } from "@playwright/test";

const frontend = "http://127.0.0.1:3301";
const backend = "http://127.0.0.1:4401";
const issuer = "http://127.0.0.1:4402";

if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL to a disposable, migrated PostgreSQL test database.");

export default defineConfig({
  testDir: "./tests",
  workers: 1,
  use: { baseURL: frontend, trace: "retain-on-failure", channel: process.env.PLAYWRIGHT_CHANNEL },
  webServer: [
    { command: "node tests/identity-provider.mjs", url: issuer, stdout: process.env.SUPPORTFLOW_TEST_DEBUG ? "pipe" : "ignore" },
    {
      command: "npm run dev:api",
      port: 4401,
      stdout: process.env.SUPPORTFLOW_TEST_DEBUG ? "pipe" : "ignore",
      env: {
        NODE_ENV: "test",
        PORT: "4401",
        WEB_ORIGIN: frontend,
        OIDC_ISSUER: issuer,
        OIDC_CLIENT_ID: "supportflow-test",
        OIDC_CLIENT_SECRET: "fixture-secret",
        INVITE_EMAIL_API_KEY: "fixture-email-key",
        INVITE_EMAIL_FROM: "SupportFlow <test@supportflow.example>",
        TEST_EMAIL_ENDPOINT: issuer + "/mailbox",
        AI_ENDPOINT: issuer + "/ai",
        AI_MODEL: "supportflow-demo-fixture",
      },
    },
    {
      command: "npm run dev:web",
      url: frontend,
      env: { API_ORIGIN: backend, PORT: "3301" },
    },
  ],
});
