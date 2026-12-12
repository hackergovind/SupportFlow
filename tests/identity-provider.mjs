// A disposable OIDC provider for the browser tests. This never runs in the app.
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

const issuer = "http://127.0.0.1:4402";
const appId = "supportflow-test";
const callback = "http://127.0.0.1:3301/api/v1/auth/callback";
const { privateKey, publicKey } = await generateKeyPair("RS256");
const jwk = { ...await exportJWK(publicKey), kid: "fixture-key", alg: "RS256", use: "sig" };
const authorizationCodes = new Map();
const people = new Set(["Avery", "Morgan"]);
const inbox = new Map();
const analyses = new Map();

function json(response, data, status = 200) {
  response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  response.end(JSON.stringify(data));
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, issuer);
  if (url.pathname === "/.well-known/openid-configuration") {
    return json(response, {
      issuer,
      authorization_endpoint: issuer + "/authorize",
      token_endpoint: issuer + "/token",
      jwks_uri: issuer + "/jwks",
      response_types_supported: ["code"],
      subject_types_supported: ["public"],
      id_token_signing_alg_values_supported: ["RS256"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["client_secret_basic"],
    });
  }
  if (url.pathname === "/jwks") return json(response, { keys: [jwk] });
  if (url.pathname === "/authorize") {
    const p = url.searchParams;
    if (p.get("client_id") !== appId || p.get("redirect_uri") !== callback ||
        p.get("response_type") !== "code" || p.get("code_challenge_method") !== "S256" ||
        !p.get("code_challenge") || !p.get("state") || !p.get("nonce")) {
      return json(response, { error: "invalid_request" }, 400);
    }
    const name = p.get("person");
    if (!people.has(name)) {
      const links = [...people].map(person => {
        const next = new URL(url);
        next.searchParams.set("person", person);
        return `<a href="${next.href.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}">Continue as ${person}</a>`;
      });
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return response.end(links.join("<br>"));
    }
    const code = randomUUID();
    authorizationCodes.set(code, { name, nonce: p.get("nonce"), challenge: p.get("code_challenge") });
    const destination = new URL(callback);
    destination.searchParams.set("code", code);
    destination.searchParams.set("state", p.get("state"));
    response.writeHead(302, { Location: destination.href });
    return response.end();
  }
  if (url.pathname === "/token" && request.method === "POST") {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const form = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
    const code = form.get("code");
    const transaction = authorizationCodes.get(code);
    const basic = request.headers.authorization?.match(/^Basic (.+)$/i);
    const credentials = basic ? Buffer.from(basic[1], "base64").toString("utf8").split(":").map(decodeURIComponent) : [];
    const challenge = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
    const checks = {
      credentials: credentials[0] === appId && credentials[1] === "fixture-secret",
      grant: form.get("grant_type") === "authorization_code",
      redirect: form.get("redirect_uri") === callback,
      code: Boolean(transaction),
      pkce: challenge === transaction?.challenge,
    };
    if (Object.values(checks).includes(false)) {
      if (process.env.SUPPORTFLOW_TEST_DEBUG) console.log("OIDC fixture token checks", checks);
      return json(response, { error: "invalid_grant" }, 400);
    }
    authorizationCodes.delete(code);
    const email = transaction.name.toLowerCase() + "@supportflow.example";
    const idToken = await new SignJWT({ name: transaction.name, nonce: transaction.nonce, email, email_verified: true })
      .setProtectedHeader({ alg: "RS256", kid: jwk.kid })
      .setIssuer(issuer).setSubject(transaction.name).setAudience(appId)
      .setIssuedAt().setExpirationTime("5m").sign(privateKey);
    return json(response, { access_token: randomUUID(), token_type: "Bearer", id_token: idToken });
  }
  if (url.pathname === "/mailbox" && request.method === "POST") {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const { to, text } = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (request.headers.authorization !== "Bearer fixture-email-key" || !to?.[0] || !text) {
      return json(response, { error: "invalid_email" }, 400);
    }
    inbox.set(to[0], text);
    return json(response, { id: randomUUID() });
  }
  if (url.pathname === "/mailbox") {
    const text = inbox.get(url.searchParams.get("to"));
    return json(response, { text }, text ? 200 : 404);
  }
  if (url.pathname === "/ai" && request.method === "POST") {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const { messages } = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const context = JSON.parse(messages[1].content);
    const draft = messages[0].content.startsWith("Write a concise");
    if (draft && JSON.stringify(context).includes("staff-only-fixture")) return json(response, { error: "invalid_context" }, 400);
    await new Promise(resolve => setTimeout(resolve, draft ? 100 : 500));
    const run = (analyses.get(context.subject) ?? 0) + 1;
    if (!draft) analyses.set(context.subject, run);
    if (!draft && context.subject.startsWith("Needs retry") && run === 3) {
      return json(response, { error: "unavailable" }, 503);
    }
    const result = draft
      ? { body: "Thanks for reporting this. We’ll review the issue and follow up." }
      : {
        category: context.subject.startsWith("Needs retry") && run === 1 ? "INVALID" : "BILLING",
        priority: "HIGH",
        sentiment: "Concerned",
        summary: "The Customer is asking about an invoice.",
      };
    return json(response, { choices: [{ message: { content: JSON.stringify(result) } }] });
  }
  return json(response, { ready: true });
});

server.listen(4402, "127.0.0.1");
