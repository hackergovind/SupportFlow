"use client";

import { useEffect, useState } from "react";
import { useWorkspaceApi } from "./api-client";
import { ActivityList } from "./ticket-desk";
import { categories, priorities, ticketStatuses, type Activity, type TicketRow } from "./ticket-types";

type Dashboard = {
  total: number;
  open: number;
  urgentOrHigh: number;
  from: string;
  through: string;
  workload: { assigneeId: string | null; name: string; count: number }[];
  trend: { day: string; category: keyof typeof categories; count: number }[];
};
type AuditPage = { items: Activity[]; next: string | null };

export function InsightsPanel({ owner, auditOnly = false, onOpenTicket, onSeeTickets }: {
  owner: boolean;
  auditOnly?: boolean;
  onOpenTicket?: (id: string) => void;
  onSeeTickets?: () => void;
}) {
  const requestApi = useWorkspaceApi();
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [audit, setAudit] = useState<Activity[]>([]);
  const [nextAudit, setNextAudit] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [recent, setRecent] = useState<TicketRow[]>([]);

  async function refresh(signal?: AbortSignal) {
    setError("");
    setBusy(true);
    try {
      const [metrics, history, tickets] = await Promise.all([
        auditOnly ? Promise.resolve(null) : requestApi<Dashboard>("/dashboard", { signal }),
        owner ? requestApi<AuditPage>("/audit", { signal }) : Promise.resolve({ items: [], next: null }),
        auditOnly ? Promise.resolve({ items: [] }) : requestApi<{ items: TicketRow[] }>("/tickets", { signal }),
      ]);
      setDashboard(metrics);
      setAudit(history.items);
      setNextAudit(history.next);
      setRecent(tickets.items.slice(0, 5));
    } catch (failure) {
      if (!signal?.aborted) setError(failure instanceof Error ? failure.message : "Could not load Workspace metrics.");
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [owner, auditOnly, requestApi]);

  async function moreAudit() {
    if (!nextAudit) return;
    setBusy(true);
    setError("");
    try {
      const page = await requestApi<AuditPage>("/audit?after=" + encodeURIComponent(nextAudit));
      const seen = new Set(audit.map(event => event.id));
      setAudit([...audit, ...page.items.filter(event => !seen.has(event.id))]);
      setNextAudit(page.next);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not load earlier activity.");
    } finally {
      setBusy(false);
    }
  }

  if (auditOnly) return (
    <section className="panel">
      <div className="section-row">
        <h2>Audit history</h2>
        <button className="secondary" disabled={busy} onClick={() => void refresh()}>Refresh activity</button>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      <ActivityList events={audit} />
      {nextAudit && <button className="secondary" disabled={busy} onClick={() => void moreAudit()}>Load earlier activity</button>}
    </section>
  );

  const categoryCounts = new Map<keyof typeof categories, number>();
  for (const row of dashboard?.trend ?? []) categoryCounts.set(row.category, (categoryCounts.get(row.category) ?? 0) + row.count);
  const volume = [...categoryCounts.values()].reduce((sum, count) => sum + count, 0);
  const assigned = dashboard?.workload.filter(row => row.assigneeId).reduce((sum, row) => sum + row.count, 0) ?? 0;
  const stats = [
    { name: "Total Tickets", value: dashboard?.total, detail: "Across all statuses" },
    { name: "Open workload", value: dashboard?.open, detail: "Open, in progress, or waiting" },
    { name: "High or urgent", value: dashboard?.urgentOrHigh, detail: "Open workload" },
    { name: "Assigned Tickets", value: dashboard ? assigned : undefined, detail: "Open workload with an assignee" },
  ];

  return (
    <div className="overview" aria-labelledby="dashboard-heading">
      <div className="overview-caption">
        <h2 id="dashboard-heading">Workspace dashboard</h2>
        <button className="secondary" disabled={busy} onClick={() => void refresh()}>Refresh</button>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      <dl className="metrics">
        {stats.map(stat => (
          <div className="metric" key={stat.name}>
            <dt>{stat.name}</dt><dd>{stat.value ?? "—"}</dd><small>{stat.detail}</small>
          </div>
        ))}
      </dl>
      <div className="overview-grid">
        <section className="dash-panel" aria-labelledby="volume-heading">
          <header className="dash-panel-header"><div><h3 id="volume-heading">Ticket volume</h3><p>New Tickets by category · Last 30 days</p></div></header>
          <div className="dash-panel-body">
            {dashboard && volume ? (
              <ul className="volume-list">{[...categoryCounts].sort((a, b) => b[1] - a[1]).map(([category, count]) => (
                <li key={category}>
                  <span>{categories[category]}</span>
                  <div className="volume-track" aria-hidden="true"><div style={{ width: (count / volume * 100) + "%" }} /></div>
                  <strong>{count}</strong>
                </li>
              ))}</ul>
            ) : <p className="muted">{busy ? "Loading Ticket volume…" : "No Tickets in this period."}</p>}
          </div>
        </section>
        <section className="dash-panel" aria-labelledby="workload-heading">
          <header className="dash-panel-header"><div><h3 id="workload-heading">Team workload</h3><p>Open Tickets by assignee</p></div></header>
          <div className="dash-panel-body">
            {dashboard?.workload.length ? (
              <ul className="workload-list">{dashboard.workload.map(row => (
                <li key={row.assigneeId ?? "none"}>
                  <span className="workload-person"><span className="workload-initial" aria-hidden="true">{row.name[0]}</span>{row.name}</span>
                  <strong>{row.count}</strong>
                </li>
              ))}</ul>
            ) : <p className="muted">{busy ? "Loading workload…" : "No open workload."}</p>}
          </div>
        </section>
      </div>
      <section className="dash-panel" aria-labelledby="recent-heading">
        <header className="dash-panel-header">
          <div><h3 id="recent-heading">Recent Tickets</h3><p>Latest customer issues in this Workspace</p></div>
          <button className="secondary" onClick={onSeeTickets}>View all Tickets</button>
        </header>
        {recent.length ? (
          <div className="table-scroll">
            <table className="data-table recent-table">
              <thead><tr><th scope="col">Subject</th><th scope="col">Customer</th><th scope="col">Status</th><th scope="col">Priority</th></tr></thead>
              <tbody>{recent.map(ticket => (
                <tr key={ticket.id}>
                  <td><button className="text-button" onClick={() => onOpenTicket?.(ticket.id)}>{ticket.subject}</button></td>
                  <td>{ticket.customer.name}</td>
                  <td><span data-state={ticket.status} className="ticket-pill">{ticketStatuses[ticket.status]}</span></td>
                  <td><span data-priority={ticket.priority} className="ticket-pill">{priorities[ticket.priority]}</span></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className="dash-panel-body muted">{busy ? "Loading Tickets…" : "No Tickets yet."}</p>}
      </section>
    </div>
  );
}
