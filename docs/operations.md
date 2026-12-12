# SupportFlow operations

## Staging and production

Give each environment its own database, identity client, email credentials, and AI settings. Set `WEB_ORIGIN` to the public HTTPS frontend address, register the exact callback with the identity provider, and route API requests to the private NestJS service. Apply migrations before starting the release. Build the web app with its staging or production `API_ORIGIN`.

Before a release, run the browser suite against a disposable database. In the staging environment, verify sign-in with the staging identity provider, send a Workspace invitation to a test account, and check that analysis and drafts work through the configured model. Check the staff demo from intake through recorded reply and confirm a separate Workspace sees only its own records. Label any seeded data and distinguish simulated services in the demo.

For automatic triage, configure a Gemini Decisions key and a separate chat completion provider for customer replies. Verify the customer email address before relying on automatic delivery. Review the automation status and audit trail for classification, assignment, email acceptance, and closure. When a Gmail SMTP attempt has an uncertain outcome, check the sender's mailbox before any manual resend. Keep team membership current: automatic assignment considers active Workspace memberships and balances open Ticket counts; it does not infer who is online.

Gmail intake is opt-in through `INBOUND_EMAIL_ENABLED=1` and a single configured Workspace. Monitor the `SupportFlow` label for unread mail and the `SupportFlow/Processed` label for imported mail. The worker creates the labels, but Gmail filters or manual labeling decide which messages enter the queue. Do not label personal or unrelated mail for intake. Message-ID and IMAP UID metadata are retained for deduplication; attachments are excluded from the Ticket body. Oversized mail remains unread for manual handling.

## Backup and restore

Enable managed PostgreSQL backups and document who can restore them. Rehearse recovery in a separate database with access limited to the operator. Use `pg_dump --format=custom` and `pg_restore --exit-on-error` if practicing with the PostgreSQL CLI. Restore into an empty database and confirm migrations, a Workspace, its Customers and Tickets, and related history before declaring the restore usable. Keep the restore database separate from production services.

## Manual Workspace deletion

Before production, record the approved primary retention policy, recovery-window duration, backup expiry, and responsible operator. Use the policy to establish the calendar date for permanent deletion. Confirm the request through the account owner and log the request, approval, Workspace ID, and target date in the operations system.

1. Keep the Workspace data recoverable during the agreed window. Resolve pending cancellations and any applicable hold before executing the deletion.
2. Have a second authorized operator compare the exact Workspace ID and name against the approved request and confirm the target environment.
3. Use a database transaction to delete only the verified Workspace ID. Workspace foreign keys remove its Memberships, Customers, Tickets, conversations, AI records, invitations, notifications, and Audit history. The active Workspace on affected sessions is cleared. Users with other Memberships remain available to their other Workspaces.
4. Before committing, check the target Workspace is absent and that a separately named control Workspace still exists. Record the outcome and the date on which retained backups expire. If a backup is restored, apply the outstanding deletion log before returning the restored service to use.

The production vendor selections and retention durations are open deployment decisions. The local demo uses disposable data and does not set production policy.
