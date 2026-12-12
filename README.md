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

Set `INVITE_EMAIL_API_KEY` and `INVITE_EMAIL_FROM` for staff invitations through the [Resend email API](https://resend.com/docs/api-reference/emails/send-email). The identity provider must return a verified email claim to accept an invitation. Set `GEMINI_API_KEY` for category and priority decisions through `gemini-decision-1`. Set `AI_ENDPOINT=https://integrate.api.nvidia.com/v1/chat/completions`, `AI_MODEL=nvidia/nemotron-3.5-bolt-e4b`, and `AI_API_KEY` for NVIDIA reply generation. Set `AUTO_REPLY_SMTP_USER`, `AUTO_REPLY_SMTP_PASSWORD`, and `AUTO_REPLY_EMAIL_FROM` to send customer replies through Gmail SMTP, or use `AUTO_REPLY_EMAIL_API_KEY` and `AUTO_REPLY_EMAIL_FROM` for Resend. Keep all credentials in the ignored local `.env` or a deployment secret store. The default daily AI allowance is 200 requests per Workspace.

New Tickets enter an asynchronous automation flow. Gemini classifies category and priority. High and Critical Tickets are assigned to the active Workspace member with the smallest open workload. Low and Medium Tickets receive an automatic customer email and close only when Gemini judges that a factual response can resolve them without checking account, payment, order, or delivery records. Cases that need facts or have low confidence route to a teammate. Email failures leave the Ticket open for review. Gmail SMTP cannot guarantee a unique delivery after a crash, so an uncertain send is held for manual review instead of being retried automatically.

To create Tickets from Gmail, set `INBOUND_EMAIL_ENABLED=1`, `AUTO_REPLY_SMTP_USER`, `AUTO_REPLY_SMTP_PASSWORD`, and `INBOUND_EMAIL_WORKSPACE_ID`. The intake service creates the Gmail labels `SupportFlow` and `SupportFlow/Processed` when needed. Apply the `SupportFlow` label manually or with a Gmail filter to messages that should become Tickets. Only unread mail in that label is read. After a Ticket is created, the original message receives `SupportFlow/Processed` and is marked read. The message UID and mailbox validity are stored so a restarted worker does not create a duplicate Ticket. Attachments and mail over 1 MB are not imported. In the local demo, `INBOUND_EMAIL_WORKSPACE_NAME` can select the seeded Workspace by its exact unique name.

## Run the local demo

Use a separate PostgreSQL database named `supportflow_demo`. Set both `DATABASE_URL` and `SUPPORTFLOW_DEMO_DATABASE_URL` to its connection string for these commands:

```sh
npm run db:migrate
npm run build
npm run demo
```

Open [the local demo](http://127.0.0.1:3301), choose **Sign in**, then **Continue as Avery**. Select **Demo · Northwind Support** to explore the sample Tickets. The demo always uses local identity and invitation fixtures. If `GEMINI_API_KEY` and `AI_*` are present in `apps/api/.env`, it uses those live AI providers. Customer email stays in the local mailbox fixture unless you set `SUPPORTFLOW_LIVE_EMAIL=1` before `npm run demo`; with that flag, creating a Ticket with a real Customer address can send a real email.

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
