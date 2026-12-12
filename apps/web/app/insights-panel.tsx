"use client";

import { useEffect, useState } from "react";
import { requestApi } from "./api-client";
import { ActivityList } from "./ticket-desk";
import { categories, type Activity } from "./ticket-types";

type Dashboard = {
  total: number;
  open: number;
  urgentOrHigh: number;
  from: string;
  through: string;
  workload: { assigneeId: string | null; name: string; count: number }[];
  trend: { day: string; category: keyof typeof categories; count: number }[];
};

export function InsightsPanel({ owner }: { owner: boolean }) {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [audit, setAudit] = useState<Activity[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function refresh(signal?: AbortSignal) {
    setError("");
    setBusy(true);
    try {
      const [metrics, history] = await Promise.all([
        requestApi<Dashboard>("/dashboard", { signal }),
        owner ? requestApi<Activity[]>("/audit", { signal }) : Promise.resolve([]),
      ]);
      setDashboard(metrics);
      setAudit(history);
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
  }, [owner]);

  return (
    <section className="panel" aria-labelledby="dashboard-heading">
      <div className="section-row">
        <h2 id="dashboard-heading">Workspace dashboard</h2>
        <button className="secondary" disabled={busy} onClick={() => void refresh()}>Refresh dashboard</button>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      {dashboard && (
        <>
          <dl className="metrics">
            <div><dt>Total Tickets</dt><dd>{dashboard.total}</dd></div>
            <div><dt>Open workload</dt><dd>{dashboard.open}</dd></div>
            <div><dt>High or urgent workload</dt><dd>{dashboard.urgentOrHigh}</dd></div>
          </dl>
          <p className="muted">Total includes all statuses. Open workload includes open, in progress, and waiting on Customer.</p>
          <h3>Workload by assignee</h3>
          {dashboard.workload.length
            ? <ul className="record-list">{dashboard.workload.map(row => <li key={row.assigneeId ?? "none"}><span>{row.name}</span><strong>{row.count}</strong></li>)}</ul>
            : <p className="muted">No open workload.</p>}
          <h3>Ticket volume by category</h3>
          <p className="muted">{dashboard.from} to {dashboard.through} UTC · Tickets created per day</p>
          {dashboard.trend.length ? (
            <table className="data-table">
              <thead><tr><th scope="col">Day</th><th scope="col">Category</th><th scope="col">Tickets</th></tr></thead>
              <tbody>{dashboard.trend.map(row => (
                <tr key={row.day + row.category}><td>{row.day}</td><td>{categories[row.category]}</td><td>{row.count}</td></tr>
              ))}</tbody>
            </table>
          ) : <p className="muted">No Tickets in this period.</p>}
        </>
      )}
      {owner && <><h3>Audit history</h3><ActivityList events={audit} /></>}
    </section>
  );
}
