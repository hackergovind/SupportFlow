"use client";

import { useEffect, useState, type FormEvent } from "react";
import { jsonRequest, useWorkspaceApi, roles, type Role, type Workspace } from "./api-client";

type Member = { userId: string; role: Role; user: { displayName: string; verifiedEmail: string | null } };

export function TeamPanel({ workspace, onChange }: { workspace: Workspace; onChange: () => Promise<void> }) {
  const requestApi = useWorkspaceApi();
  const [members, setMembers] = useState<Member[]>([]);
  const [name, setName] = useState(workspace.name);
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ member: Member; kind: "revoke" | "transfer" } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    requestApi<Member[]>("/team/members", { signal: controller.signal }).then(setMembers).catch((failure: Error) => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [requestApi]);

  async function change(path: string, request: RequestInit, outcome: string, refreshWorkspace = false) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await requestApi(path, request);
      setMembers(await requestApi<Member[]>("/team/members"));
      if (refreshWorkspace) await onChange();
      setNotice(outcome);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not update the Workspace.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await change("/team/invitations", jsonRequest("POST", { email }), "Invitation email sent.")) setEmail("");
  }

  function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void change("/team/settings", jsonRequest("PATCH", { name }), "Workspace name saved.", true);
  }

  async function confirmAction() {
    if (!pending) return;
    const { member, kind } = pending;
    const done = kind === "revoke"
      ? await change("/team/members/" + member.userId, { method: "DELETE" }, "Membership revoked.")
      : await change("/team/ownership", jsonRequest("POST", { userId: member.userId }), "Ownership transferred.", true);
    if (done) setPending(null);
  }

  return (
    <section className="panel" aria-labelledby="team-heading">
      <h2 id="team-heading">Workspace team</h2>
      {error && <p className="alert" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <form onSubmit={invite}>
        <label htmlFor="invite-email">Invite an Agent by email</label>
        <div className="form-row">
          <input id="invite-email" type="email" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} disabled={busy} />
          <button className="primary" disabled={busy}>Send invitation</button>
        </div>
      </form>
      <ul className="record-list">
        {members.map(member => {
          const editable = member.role !== "OWNER" && (workspace.role === "OWNER" || member.role === "AGENT");
          return (
            <li key={member.userId}>
              <span><strong>{member.user.displayName}</strong><small>{member.user.verifiedEmail}</small></span>
              {workspace.role === "OWNER" && editable
                ? <select aria-label={`Role for ${member.user.displayName}`} value={member.role} disabled={busy}
                    onChange={event => void change("/team/members/" + member.userId, jsonRequest("PATCH", { role: event.target.value }), "Role updated.")}>
                    <option value="AGENT">Agent</option><option value="ADMIN">Admin</option>
                  </select>
                : <span>{roles[member.role]}</span>}
              {editable && <button className="secondary" disabled={busy} onClick={() => setPending({ member, kind: "revoke" })}>Revoke access</button>}
              {workspace.role === "OWNER" && editable && (
                <button className="secondary" disabled={busy} onClick={() => setPending({ member, kind: "transfer" })}>Transfer ownership</button>
              )}
            </li>
          );
        })}
      </ul>
      {pending && (
        <div className="action-confirm" role="group" aria-label="Confirm membership change">
          <p>{pending.kind === "revoke" ? "Revoke access for" : "Transfer ownership to"} {pending.member.user.displayName}?</p>
          <button type="button" className="primary" disabled={busy} onClick={() => void confirmAction()}>Confirm</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => setPending(null)}>Cancel</button>
        </div>
      )}
      <form onSubmit={rename}>
        <label htmlFor="rename-workspace">Rename this Workspace</label>
        <div className="form-row">
          <input id="rename-workspace" required maxLength={80} value={name} onChange={event => setName(event.target.value)} disabled={busy} />
          <button className="secondary" disabled={busy}>Save name</button>
        </div>
      </form>
    </section>
  );
}
