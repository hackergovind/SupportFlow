import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const web = fileURLToPath(new URL("../apps/web/", import.meta.url));
const next = fileURLToPath(new URL("../node_modules/next/dist/bin/next", import.meta.url));
const localSecrets = fileURLToPath(new URL("../apps/api/.env", import.meta.url));
if (existsSync(localSecrets)) process.loadEnvFile(localSecrets);
const connection = process.env.SUPPORTFLOW_DEMO_DATABASE_URL;
const database = connection ? new URL(connection) : null;
if (!database || !["127.0.0.1", "localhost"].includes(database.hostname) ||
    !database.pathname.endsWith("_demo")) {
  throw new Error("Set SUPPORTFLOW_DEMO_DATABASE_URL to a local, migrated database with a name ending in _demo.");
}

const common = { ...process.env, DATABASE_URL: database.href };
const seed = spawnSync(process.execPath, ["apps/api/dist/seed-demo.js"], { cwd: root, env: common, stdio: "inherit", windowsHide: true });
if (seed.status !== 0) process.exit(seed.status ?? 1);

const webOrigin = "http://127.0.0.1:3301";
const apiOrigin = "http://127.0.0.1:4401";
const fixture = "http://127.0.0.1:4402";
const children = [
  spawn(process.execPath, ["tests/identity-provider.mjs"], { cwd: root, env: common, stdio: "inherit", windowsHide: true }),
  spawn(process.execPath, ["apps/api/dist/main.js"], {
    cwd: root, stdio: "inherit", windowsHide: true, env: {
      ...common, NODE_ENV: "test", WEB_ORIGIN: webOrigin, PORT: "4401", API_HOST: "127.0.0.1",
      OIDC_ISSUER: fixture, OIDC_CLIENT_ID: "supportflow-test", OIDC_CLIENT_SECRET: "fixture-secret",
      TEST_EMAIL_ENDPOINT: fixture + "/mailbox", INVITE_EMAIL_FROM: "Demo <test@supportflow.example>",
      INVITE_EMAIL_API_KEY: "fixture-email-key",
      TEST_AUTO_REPLY_EMAIL_ENDPOINT: process.env.SUPPORTFLOW_LIVE_EMAIL === "1" ? undefined : fixture + "/mailbox",
      AI_ENDPOINT: process.env.AI_ENDPOINT ?? fixture + "/ai",
      AI_MODEL: process.env.AI_MODEL ?? "supportflow-demo-fixture",
    },
  }),
  spawn(process.execPath, [next, "dev", "--hostname", "127.0.0.1", "--port", "3301"], {
    cwd: web, stdio: "inherit", windowsHide: true, env: {
      ...common, API_ORIGIN: apiOrigin, NEXT_PUBLIC_SUPPORTFLOW_DEMO: "1",
      NEXT_PUBLIC_SUPPORTFLOW_LIVE_AUTOMATION: process.env.SUPPORTFLOW_LIVE_EMAIL === "1" ? "1" : "0",
      NEXT_PUBLIC_SUPPORTFLOW_INBOUND_EMAIL: process.env.INBOUND_EMAIL_ENABLED === "1" ? "1" : "0",
    },
  }),
];

let closing = false;
function stop(code) {
  if (closing) return;
  closing = true;
  for (const child of children) child.kill();
  process.exitCode = code;
}
for (const child of children) {
  child.on("exit", code => stop(code ?? 1));
  child.on("error", error => {
    console.error(error.message);
    stop(1);
  });
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
console.log("SupportFlow local demo: " + webOrigin);
