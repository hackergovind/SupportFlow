# SupportFlow

SupportFlow is an internal support application built with Next.js, NestJS, Prisma, and PostgreSQL. See the [MVP specification](./SPEC.md) for the staff workflows and delivery scope.

## Run locally

Use Node.js 24 and npm. Start PostgreSQL with `docker compose up -d database` or provide a separate PostgreSQL instance. Copy the API environment example to `apps/api/.env` and set the values for your database and identity provider.

Register a confidential web client with your OpenID Connect provider. Enable the authorization code flow, PKCE with S256, and `client_secret_basic`. Register `http://127.0.0.1:3000/api/v1/auth/callback` as an exact redirect URI for local use. For a deployed instance, use its public HTTPS frontend origin for both the registered callback and `WEB_ORIGIN`.

```sh
npm install
npm run db:generate
npm run db:migrate
```

Run `npm run dev:api` and `npm run dev:web` in separate terminals. Open [SupportFlow locally](http://127.0.0.1:3000).

The browser uses the frontend origin for API requests. The Next.js server forwards those requests to the NestJS API. Set `API_ORIGIN` on the web server if the NestJS API is reachable at a different address. Keep the API behind the frontend or a trusted reverse proxy in deployment.

Set `INVITE_EMAIL_API_KEY` and `INVITE_EMAIL_FROM` for staff invitations through the [Resend email API](https://resend.com/docs/api-reference/emails/send-email). The identity provider must return a verified email claim to accept an invitation. Set `AI_ENDPOINT` to a chat completions endpoint that accepts JSON mode, `AI_MODEL` to the model identifier, and `AI_API_KEY` when required by the provider. The default daily AI allowance is 200 requests per Workspace.

## Run the local demo

Use a separate PostgreSQL database named `supportflow_demo`. Set both `DATABASE_URL` and `SUPPORTFLOW_DEMO_DATABASE_URL` to its connection string for these commands:

```sh
npm run db:migrate
npm run build
npm run demo
```

Open [the local demo](http://127.0.0.1:3301), choose **Sign in**, then **Continue as Avery**. Select **Demo · Northwind Support** to explore the sample Tickets. The demo uses local fixtures for identity, invitations, and AI.

See [operations](./docs/operations.md) for staging, backups, and the manual Workspace deletion procedure.

## Verify the Workspace workflow

Use a disposable PostgreSQL database and export its connection string as `DATABASE_URL` in the terminal. The integration tests start a local OpenID Connect provider fixture and exercise the real application through a browser and its public API.

```sh
npm run db:generate
npm run db:migrate
npx playwright install chromium
npm run test:e2e
npm run build
```

To use an installed Playwright browser channel, set `PLAYWRIGHT_CHANNEL` to its name before running the suite.
