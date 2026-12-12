"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, roles, WorkspaceScope, type Workspace } from "./api-client";
import { TeamPanel } from "./team-panel";
import { TicketDesk } from "./ticket-desk";
import { InsightsPanel } from "./insights-panel";

type User = { id: string; displayName: string };
type View = "Overview" | "Tickets" | "Team" | "Audit history";
type Screen =
  | { type: "loading" }
  | { type: "signed-out" }
  | { type: "unavailable" }
  | { type: "signed-in"; user: User; workspaces: Workspace[]; active: Workspace | null };

async function loadScreen(signal?: AbortSignal): Promise<Screen> {
  const user = await fetch(api + "/auth/me", { cache: "no-store", signal });
  if (user.status === 401) return { type: "signed-out" };
  if (!user.ok) throw new Error("Could not load your session.");
  const [workspaces, active] = await Promise.all([
    fetch(api + "/workspaces", { cache: "no-store", signal }),
    fetch(api + "/workspaces/current", { cache: "no-store", signal }),
  ]);
  if (!workspaces.ok || (!active.ok && ![403, 404].includes(active.status))) {
    throw new Error("Could not load your Workspaces.");
  }
  return {
    type: "signed-in",
    user: await user.json(),
    workspaces: await workspaces.json(),
    active: active.ok ? await active.json() : null,
  };
}

export default function WorkspacePage() {
  const [screen, setScreen] = useState<Screen>({ type: "loading" });
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [invitation, setInvitation] = useState("");
  const [view, setView] = useState<View>("Overview");
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedTicket, setSelectedTicket] = useState("");
  const demo = process.env.NEXT_PUBLIC_SUPPORTFLOW_DEMO === "1";
  const liveAutomation = process.env.NEXT_PUBLIC_SUPPORTFLOW_LIVE_AUTOMATION === "1";

  useEffect(() => {
    let current = true;
    const invitationToken = new URLSearchParams(window.location.hash.slice(1)).get("invitation");
    if (invitationToken && /^[\w-]{43}$/.test(invitationToken)) {
      window.sessionStorage.setItem("supportflowInvitation", invitationToken);
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    setInvitation(window.sessionStorage.getItem("supportflowInvitation") ?? "");
    if (new URLSearchParams(window.location.search).get("signIn") === "failed") {
      setError("Sign-in didn’t complete. Please try again.");
      window.history.replaceState(null, "", window.location.pathname);
    }
    loadScreen().then(next => { if (current) setScreen(next); }).catch(() => {
      if (current) setScreen({ type: "unavailable" });
    });
    return () => { current = false; };
  }, []);

  async function change(path: string, failure: string, data?: object) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(api + path, {
        method: "POST",
        ...(data ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) } : {}),
      });
      if (response.status === 401) {
        setScreen({ type: "signed-out" });
        setError("Your session ended. Please sign in again.");
        return false;
      }
      if (!response.ok) throw new Error();
      setScreen(await loadScreen());
      return true;
    } catch {
      setError(failure);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function createWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Enter a Workspace name.");
      return;
    }
    if (await change("/workspaces", "Could not create the Workspace. Please try again.", { name: trimmed })) {
      setName("");
      setCreateOpen(false);
      openView("Overview");
    }
  }

  function clearInvitation() {
    window.sessionStorage.removeItem("supportflowInvitation");
    setInvitation("");
  }

  async function acceptInvitation() {
    if (await change("/team/invitations/accept", "Could not accept this invitation. Check that you signed in with the email address that was invited.", { token: invitation })) clearInvitation();
  }

  function openView(next: View, ticketId = "") {
    setView(next);
    setSelectedTicket(ticketId);
  }

  async function selectWorkspace(id: string) {
    if (await change("/workspaces/current", "Could not open that Workspace.", { id })) openView("Overview");
  }

  const workspaceForm = (
    <section className="panel" aria-labelledby="create-heading">
      <h2 id="create-heading">Create a Workspace</h2>
      <form onSubmit={createWorkspace}>
        <label htmlFor="workspace-name">Workspace name</label>
        <div className="form-row">
          <input id="workspace-name" value={name} onChange={event => setName(event.target.value)}
            maxLength={80} required disabled={busy} />
          <button className="primary" type="submit" disabled={busy}>Create Workspace</button>
        </div>
      </form>
    </section>
  );

  if (screen.type === "signed-in") {
    const views: View[] = ["Overview", "Tickets"];
    if (screen.active?.role !== "AGENT") views.push("Team");
    if (screen.active?.role === "OWNER") views.push("Audit history");
    const currentView = views.includes(view) ? view : "Overview";
    return (
      <div className="app-shell">
        <aside className="app-sidebar" aria-label="SupportFlow navigation">
          <a className="brand" href="/" aria-label="SupportFlow home"><span className="brand-mark">SF</span><span>SupportFlow</span></a>
          <div className="workspace-picker">
            <h2 id="workspaces-heading">Workspaces</h2>
            {screen.workspaces.length > 0 && (
              <ul className="workspace-list">
                {screen.workspaces.map(workspace => (
                  <li key={workspace.id}>
                    <button aria-current={workspace.id === screen.active?.id ? "true" : undefined}
                      disabled={busy || workspace.id === screen.active?.id} onClick={() => void selectWorkspace(workspace.id)}>
                      <span>{workspace.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button className="sidebar-create" disabled={busy} onClick={() => setCreateOpen(value => !value)}>Add Workspace</button>
          </div>
          {screen.active && (
            <nav className="sidebar-nav" aria-label="Workspace sections">
              {views.map(item => (
                <button key={item} aria-current={currentView === item ? "page" : undefined} onClick={() => openView(item)}>{item}</button>
              ))}
            </nav>
          )}
          <div className="sidebar-account">
            <span className="account-initial" aria-hidden="true">{screen.user.displayName.slice(0, 1).toUpperCase()}</span>
            <div><span>Signed in as {screen.user.displayName}</span><button disabled={busy} onClick={() => void change("/auth/logout", "Could not sign out.")}>Sign out</button></div>
          </div>
        </aside>
        <main className="app-main">
          <header className="app-toolbar">
            <span className="toolbar-view">{screen.active ? currentView : "Workspace access"}</span>
            <div className="toolbar-actions">
              {demo && <span className="demo-tag" title={liveAutomation
                ? "Sample data and simulated identity; Gemini, NVIDIA, and customer email are live"
                : "Uses sample data and simulated identity, email, and AI"}>{liveAutomation ? "Local demo · live AI and email" : "Local demo"}</span>}
              {screen.active && <button className="primary" onClick={() => openView("Tickets")}>New Ticket</button>}
            </div>
          </header>
          <div className="app-content workspace-content">
            {error && <p className="alert" role="alert">{error}</p>}
            {invitation && (
              <section className="panel" aria-label="Workspace invitation">
                <h2>Workspace invitation</h2>
                <div className="form-row">
                  <button className="primary" disabled={busy} onClick={() => void acceptInvitation()}>Accept invitation</button>
                  <button className="secondary" disabled={busy} onClick={clearInvitation}>Dismiss</button>
                </div>
              </section>
            )}
            <section className="current" aria-label="Current Workspace">
              <div><span className="muted">{screen.active ? "Active Workspace" : "SupportFlow Workspace"}</span>
                <h1>{screen.active?.name ?? "Choose a Workspace"}</h1></div>
              {screen.active && <p className="role">{roles[screen.active.role]}</p>}
              {!screen.active && screen.workspaces.length > 0 && <p className="muted">Select a Workspace from the sidebar to open it.</p>}
            </section>
            {(createOpen || (!screen.active && !screen.workspaces.length)) && workspaceForm}
            {screen.active && (
              <WorkspaceScope.Provider key={screen.active.id} value={screen.active.id}>
                {currentView === "Overview" && (
                  <InsightsPanel owner={false} onOpenTicket={id => openView("Tickets", id)} onSeeTickets={() => openView("Tickets")} />
                )}
                {currentView === "Tickets" && <TicketDesk selectedId={selectedTicket} />}
                {currentView === "Team" && <TeamPanel workspace={screen.active} onChange={async () => setScreen(await loadScreen())} />}
                {currentView === "Audit history" && <InsightsPanel owner auditOnly />}
              </WorkspaceScope.Provider>
            )}
          </div>
        </main>
      </div>
    );
  }

  return (
    <>
      <header className="topbar">
        <a className="brand" href="/" aria-label="SupportFlow home">
          <span className="brand-mark" aria-hidden="true">SF</span> SupportFlow
        </a>
      </header>
      <main>
        {demo && (
          <div className="demo-banner">{liveAutomation
            ? "Local demo · Sample Tickets and simulated identity; live AI, Gmail intake, and customer email"
            : "Local demo · Sample Tickets and simulated identity, email, and AI"}</div>
        )}
        {error && <p className="alert" role="alert">{error}</p>}
        {screen.type === "loading" && <p className="status" role="status">Loading SupportFlow…</p>}
        {screen.type === "unavailable" && (
          <section className="welcome">
            <h1>SupportFlow is unavailable</h1>
            <p>We couldn’t load your session.</p>
            <a className="primary" href="/">Try again</a>
          </section>
        )}
        {screen.type === "signed-out" && (
          <section className="welcome">
            <h1>Your support work starts here</h1>
            <p>{invitation ? "Sign in with the email address that was invited." : "Sign in to create a Workspace or open one you already belong to."}</p>
            <a className="primary" href={api + "/auth/login"}>Sign in</a>
          </section>
        )}
      </main>
    </>
  );
}
