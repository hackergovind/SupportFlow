import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

const origin = "http://127.0.0.1:3301";
const options = { headers: { Origin: origin } };

async function signIn(page, person, destination = "/") {
  await page.goto(destination);
  await page.getByRole("link", { name: "Sign in" }).click();
  await page.getByRole("link", { name: "Continue as " + person }).click();
  await expect(page.getByText("Signed in as " + person)).toBeVisible();
}

async function createWorkspace(page, prefix) {
  const name = prefix + " " + randomUUID().slice(0, 8);
  await page.getByLabel("Workspace name").fill(name);
  await page.getByRole("button", { name: "Create Workspace" }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  return name;
}

test("a signed-in User creates a Workspace and becomes its Owner", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Your support work starts here" })).toBeVisible();
  expect((await page.request.get("/api/v1/workspaces/current")).status()).toBe(401);
  await signIn(page, "Avery");
  const name = await createWorkspace(page, "Northwind");
  await expect(page.getByRole("region", { name: "Current Workspace" }).getByText("Owner", { exact: true })).toBeVisible();

  const response = await page.request.get("/api/v1/workspaces/current");
  expect(response.ok()).toBe(true);
  expect(await response.json()).toMatchObject({ name, role: "OWNER" });
});

test("the selected Workspace survives reload and remains scoped to the session", async ({ page }) => {
  await signIn(page, "Avery");
  const first = await createWorkspace(page, "First");
  const firstWorkspace = await (await page.request.get("/api/v1/workspaces/current")).json();
  const second = await createWorkspace(page, "Second");
  const secondWorkspace = await (await page.request.get("/api/v1/workspaces/current")).json();

  await page.getByRole("button", { name: first }).click();
  await expect(page.getByRole("heading", { name: first, exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: first, exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: second })).toBeEnabled();
  const request = await page.request.get("/api/v1/workspaces/current?id=" + secondWorkspace.id);
  expect(await request.json()).toMatchObject({ id: firstWorkspace.id, role: "OWNER" });
});

test("a User without Membership cannot open another Workspace", async ({ page, browser }) => {
  await signIn(page, "Avery");
  const name = await createWorkspace(page, "Private");
  const workspace = await (await page.request.get("/api/v1/workspaces/current")).json();

  const outsider = await browser.newContext({ baseURL: origin });
  try {
    const outsiderPage = await outsider.newPage();
    await signIn(outsiderPage, "Morgan");
    await expect(outsiderPage.getByRole("button", { name })).toHaveCount(0);
    const response = await outsiderPage.request.post("/api/v1/workspaces/current", {
      ...options,
      data: { id: workspace.id },
    });
    expect(response.status()).toBe(403);
    expect((await outsiderPage.request.get("/api/v1/workspaces/current")).status()).toBe(404);
    await outsiderPage.getByRole("button", { name: "Sign out" }).click();
    await expect(outsiderPage.getByRole("link", { name: "Sign in" })).toBeVisible();
    expect((await outsiderPage.request.get("/api/v1/workspaces")).status()).toBe(401);
  } finally {
    await outsider.close();
  }
});

async function inviteMorgan(page, request) {
  const email = "morgan@supportflow.example";
  await page.getByLabel("Invite an Agent by email").fill(email);
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText("Invitation email sent.")).toBeVisible();
  const mailbox = await request.get("http://127.0.0.1:4402/mailbox?to=" + email);
  const { text } = await mailbox.json();
  return text.match(/http:\/\/127\.0\.0\.1:3301\/#invitation=[\w-]+/)[0];
}

test("a verified invitee joins as Agent and a revoked Membership loses access", async ({ page, browser, request }) => {
  await signIn(page, "Avery");
  const name = await createWorkspace(page, "Invitation");
  const link = await inviteMorgan(page, request);
  const email = "morgan@supportflow.example";
  const invitee = await browser.newContext({ baseURL: origin });
  try {
    const inviteePage = await invitee.newPage();
    await signIn(inviteePage, "Morgan", link);
    await inviteePage.getByRole("button", { name: "Accept invitation" }).click();
    await expect(inviteePage.getByRole("heading", { name, exact: true })).toBeVisible();
    await expect(inviteePage.getByText("Agent", { exact: true })).toBeVisible();
    expect((await inviteePage.request.post("/api/v1/team/invitations", { ...options, data: { email } })).status()).toBe(403);
    await page.reload();
    const member = page.getByRole("listitem").filter({ hasText: email });
    await expect(member).toBeVisible();
    await member.getByRole("button", { name: "Revoke access" }).click();
    await page.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(page.getByText("Membership revoked.")).toBeVisible();
    expect((await inviteePage.request.get("/api/v1/workspaces/current")).status()).toBe(403);
  } finally {
    await invitee.close();
  }
});

test("ownership can only pass from the Owner to an existing member", async ({ page, browser, request }) => {
  await signIn(page, "Avery");
  const name = await createWorkspace(page, "Ownership");
  const link = await inviteMorgan(page, request);
  const memberContext = await browser.newContext({ baseURL: origin });
  try {
    const memberPage = await memberContext.newPage();
    await signIn(memberPage, "Morgan", link);
    await memberPage.getByRole("button", { name: "Accept invitation" }).click();
    await expect(memberPage.getByRole("heading", { name, exact: true })).toBeVisible();
    const { id } = await (await memberPage.request.get("/api/v1/auth/me")).json();
    expect((await memberPage.request.post("/api/v1/team/ownership", { ...options, data: { userId: id } })).status()).toBe(403);
    await page.reload();
    const member = page.getByRole("listitem").filter({ hasText: "morgan@supportflow.example" });
    await member.getByRole("button", { name: "Transfer ownership" }).click();
    await page.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(page.getByRole("region", { name: "Current Workspace" }).getByText("Admin", { exact: true })).toBeVisible();
    await memberPage.reload();
    await expect(memberPage.getByRole("region", { name: "Current Workspace" }).getByText("Owner", { exact: true })).toBeVisible();
    const audit = await (await memberPage.request.get("/api/v1/audit")).json();
    expect(audit).toEqual(expect.arrayContaining([expect.objectContaining({ action: "OWNERSHIP_TRANSFERRED", recordId: id })]));
  } finally {
    await memberContext.close();
  }
});

test("staff can create, assign, update, and record a reply on a Workspace Ticket", async ({ page }) => {
  await signIn(page, "Avery");
  await createWorkspace(page, "Tickets");
  const subject = "Payment was recorded twice";
  await page.getByLabel("Ticket subject").fill(subject);
  await page.getByLabel("Customer name").fill("Example Customer");
  await page.getByLabel("Ticket description").fill("Customer reports two charges for the same invoice.");
  await page.getByRole("button", { name: "Create Ticket", exact: true }).click();
  await expect(page.getByRole("heading", { name: subject })).toBeVisible();
  await page.getByRole("button", { name: "In progress", exact: true }).click();
  await page.getByRole("button", { name: "Resolved", exact: true }).click();
  await page.getByRole("button", { name: "Closed", exact: true }).click();
  await page.getByRole("button", { name: "Reopen", exact: true }).click();
  await page.getByLabel("Assign to").selectOption({ label: "Avery" });
  await expect(page.getByRole("button", { name: "Assigned: " + subject })).toBeVisible();
  await page.getByLabel("Message").fill("We’re reviewing the duplicate charge.");
  await page.getByRole("button", { name: "Record reply" }).click();
  await expect(page.getByText("Reply recorded.", { exact: true })).toBeVisible();
  await page.getByLabel("Visibility").selectOption("INTERNAL_NOTE");
  await page.getByLabel("Message").fill("Confirm reconciliation before offering a refund.");
  await page.getByRole("button", { name: "Add Internal note", exact: true }).click();
  await expect(page.getByText("Confirm reconciliation before offering a refund.")).toBeVisible();
});

test("analysis retries preserve Ticket fields and AI replies require approval", async ({ page }) => {
  await signIn(page, "Avery");
  await createWorkspace(page, "AI review");
  const subject = "Needs retry " + randomUUID().slice(0, 8);
  const ticket = await createApiTicket(page, subject, "Invoice reconciliation for a duplicate charge.");
  const path = "/api/v1/tickets/" + ticket.id;
  await expect.poll(async () => (await (await page.request.get(path + "/analysis")).json()).latest?.status).toBe("FAILED");
  expect(await (await page.request.get(path)).json()).toMatchObject({ priority: "MEDIUM", category: "GENERAL" });
  expect((await page.request.post(path + "/analysis/retry", options)).status()).toBe(204);
  await expect.poll(async () => (await (await page.request.get(path + "/analysis")).json()).latest?.status).toBe("COMPLETED");
  expect(await (await page.request.get(path)).json()).toMatchObject({ priority: "MEDIUM", category: "GENERAL" });

  await page.request.post(path + "/messages", { ...options, data: { visibility: "INTERNAL_NOTE", body: "staff-only-fixture" } });
  await page.reload();
  await page.getByRole("button", { name: subject, exact: true }).click();
  await page.getByRole("button", { name: "Generate reply draft" }).click();
  await expect(page.getByLabel("Draft text")).toHaveValue(/Thanks for reporting/);
  const analysis = await (await page.request.get(path + "/analysis")).json();
  expect((await (await page.request.get(path)).json()).messages.filter(message => message.visibility === "REPLY")).toHaveLength(0);
  await page.getByLabel("Draft text").fill("Thanks for the report. We are reviewing your invoice.");
  await page.getByRole("button", { name: "Approve and record" }).click();
  await expect(page.getByText("Approved reply recorded.")).toBeVisible();
  const repeated = await page.request.post(path + "/drafts/" + analysis.draft.id + "/approve", {
    ...options, data: { body: "This retry cannot replace or create a reply." },
  });
  expect(repeated.ok()).toBe(true);
  expect((await (await page.request.get(path)).json()).messages.filter(message => message.visibility === "REPLY"))
    .toMatchObject([{ body: "Thanks for the report. We are reviewing your invoice." }]);
});

async function createApiTicket(page, subject, description) {
  const response = await page.request.post("/api/v1/tickets", {
    ...options, data: { subject, description, customerName: "Example", priority: "MEDIUM", category: "GENERAL" },
  });
  expect(response.status()).toBe(201);
  return response.json();
}

test("similar Tickets, dashboard, and Audit history stay in the active Workspace", async ({ page }) => {
  await signIn(page, "Avery");
  const first = await createWorkspace(page, "Dashboard test");
  const anchor = await createApiTicket(page, "Duplicate invoice refund", "Investigate the duplicate invoice.");
  const match = await createApiTicket(page, "Invoice refund status", "Customer asks about an invoice refund.");
  const { id: userId } = await (await page.request.get("/api/v1/auth/me")).json();
  const root = "/api/v1/tickets/" + anchor.id;
  expect((await page.request.post(root + "/assignment", { ...options, data: { assigneeId: userId } })).status()).toBe(204);
  expect((await page.request.post(root + "/status", { ...options, data: { status: "CLOSED" } })).status()).toBe(409);
  expect((await page.request.post(root + "/status", { ...options, data: { status: "IN_PROGRESS" } })).status()).toBe(204);
  await page.request.post(root + "/messages", { ...options, data: { body: "staff-only-fixture", visibility: "INTERNAL_NOTE" } });
  const second = await createWorkspace(page, "Separate test");
  const separate = await createApiTicket(page, "Another duplicate invoice", "Investigate the duplicate invoice.");

  expect((await page.request.get(root)).status()).toBe(404);
  expect((await page.request.get(root + "/analysis")).status()).toBe(404);
  expect(await (await page.request.get("/api/v1/dashboard")).json()).toMatchObject({ total: 1, open: 1 });
  expect(await (await page.request.get("/api/v1/audit")).json()).toEqual([]);

  await page.getByRole("button", { name: first }).click();
  await expect(page.getByRole("heading", { name: first, exact: true })).toBeVisible();
  expect((await page.request.get("/api/v1/tickets/" + separate.id)).status()).toBe(404);
  expect((await (await page.request.get(root + "/similar")).json()).map(row => row.id)).toEqual([match.id]);
  expect(await (await page.request.get("/api/v1/dashboard")).json())
    .toMatchObject({ total: 2, open: 2, workload: expect.arrayContaining([{ assigneeId: userId, name: "Avery", count: 1 }]) });
  const audit = await (await page.request.get("/api/v1/audit")).json();
  expect(audit).toEqual(expect.arrayContaining([expect.objectContaining({ action: "ASSIGNMENT_CHANGED", actorName: "Avery", recordId: anchor.id })]));
  expect(JSON.stringify(audit)).not.toContain("staff-only-fixture");
  await page.getByRole("button", { name: second }).click();
  await expect(page.getByRole("heading", { name: second, exact: true })).toBeVisible();
});
