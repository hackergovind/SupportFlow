"use client";

import { useEffect, useState, type FormEvent } from "react";
import { jsonRequest, useWorkspaceApi } from "./api-client";
import { TicketAiPanel } from "./ticket-ai-panel";
import {
  actions, categories, priorities, ticketStatuses,
  type Activity, type Assignee, type Customer, type Notification, type Ticket, type TicketRow,
} from "./ticket-types";

export function Options({ values }: { values: Record<string, string> }) {
  return Object.entries(values).map(([value, label]) => <option key={value} value={value}>{label}</option>);
}

export function ActivityList({ events }: { events: Activity[] }) {
  if (!events.length) return <p className="muted">No activity yet.</p>;
  return (
    <ul className="record-list">
      {events.map(event => (
        <li key={event.id}>
          <span>{actions[event.action] ?? event.action}{event.detail && " · " + (ticketStatuses[event.detail as keyof typeof ticketStatuses] ?? event.detail)}
            <small>{event.actorName} · {new Date(event.createdAt).toLocaleString()}</small>
            {event.recordId && <small>Record {event.recordId}</small>}
          </span>
        </li>
      ))}
    </ul>
  );
}

function TicketEditor({ ticket, assignees, busy, change, open, reload }: {
  ticket: Ticket;
  assignees: Assignee[];
  busy: boolean;
  change: (suffix: string, method: string, data: object, notice?: string) => Promise<boolean>;
  open: (id: string) => Promise<void>;
  reload: () => Promise<void>;
}) {
  const requestApi = useWorkspaceApi();
  const [editing, setEditing] = useState(false);
  const [visibility, setVisibility] = useState<"REPLY" | "INTERNAL_NOTE">("REPLY");
  const [similar, setSimilar] = useState<{ id: string; subject: string }[]>([]);

  useEffect(() => {
    let current = true;
    requestApi<typeof similar>("/tickets/" + ticket.id + "/similar").then(next => { if (current) setSimilar(next); }).catch(() => {});
    return () => { current = false; };
  }, [requestApi, ticket.id, ticket.subject, ticket.description]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const payload = Object.fromEntries(new FormData(event.currentTarget));
    if (await change("", "PATCH", payload, "Ticket updated.")) setEditing(false);
  }

  async function addMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = new FormData(form).get("body");
    if (await change("/messages", "POST", { visibility, body }, visibility === "REPLY" ? "Reply recorded." : "Internal note added.")) form.reset();
  }

  return (
    <article className="ticket-detail" aria-label="Ticket detail">
      <div className="section-row">
        <div><p className="muted">{ticket.customer.name}</p><h3>{ticket.subject}</h3></div>
        <span className="role">{ticketStatuses[ticket.status]}</span>
      </div>
      <p className="preserve-lines">{ticket.description}</p>
      <p className="muted">{categories[ticket.category]} · {priorities[ticket.priority]} priority</p>
      <p className="muted">Customer: {ticket.customer.name}{ticket.customer.email ? " · " + ticket.customer.email : " · no email address"}</p>
      <div className="action-row">
        {ticket.nextStatuses.map(status => (
          <button className="secondary" key={status} disabled={busy} onClick={() => void change("/status", "POST", { status })}>
            {status === "OPEN" ? "Reopen" : ticketStatuses[status]}
          </button>
        ))}
        <button className="secondary" disabled={busy} onClick={() => setEditing(!editing)}>{editing ? "Cancel edit" : "Edit Ticket"}</button>
      </div>
      {editing && (
        <form className="field-stack" onSubmit={save}>
          <label>Subject<input name="subject" defaultValue={ticket.subject} required maxLength={160} /></label>
          <label>Description<textarea name="description" defaultValue={ticket.description} required maxLength={6000} /></label>
          <label>Category<select name="category" defaultValue={ticket.category}><Options values={categories} /></select></label>
          <label>Priority<select name="priority" defaultValue={ticket.priority}><Options values={priorities} /></select></label>
          <button className="primary" disabled={busy}>Save Ticket</button>
        </form>
      )}
      <label className="field">Assign to
        <select value={ticket.assigneeId ?? ""} disabled={busy} onChange={event => void change("/assignment", "POST", { assigneeId: event.target.value || null })}>
          <option value="">Unassigned</option>
          {assignees.map(assignee => <option key={assignee.id} value={assignee.id}>{assignee.displayName}</option>)}
        </select>
      </label>
      <h4>Conversation</h4>
      {ticket.messages.length === 0 && <p className="muted">No messages yet.</p>}
      <ol className="conversation">
        {ticket.messages.map(message => (
          <li key={message.id} data-visibility={message.visibility}>
            <strong>{message.visibility === "REPLY" ? "Customer-visible reply" : "Internal note"}</strong>
            <small>{message.authorName} · {new Date(message.createdAt).toLocaleString()}</small>
            <p className="preserve-lines">{message.body}</p>
          </li>
        ))}
      </ol>
      <form className="field-stack" onSubmit={addMessage}>
        <label>Visibility<select value={visibility} onChange={event => setVisibility(event.target.value as typeof visibility)}>
          <option value="REPLY">Customer-visible reply</option><option value="INTERNAL_NOTE">Internal note</option>
        </select></label>
        <label>Message<textarea name="body" rows={3} required maxLength={6000} /></label>
        <button className="primary" disabled={busy}>{visibility === "REPLY" ? "Record reply" : "Add Internal note"}</button>
      </form>
      <TicketAiPanel ticketId={ticket.id} onUpdate={reload} />
      <h4>Similar Tickets</h4>
      {similar.length > 0 ? (
        <ul className="record-list">
          {similar.map(candidate => (
            <li key={candidate.id}><button className="text-button" onClick={() => void open(candidate.id)}>{candidate.subject}</button></li>
          ))}
        </ul>
      ) : <p className="muted">No similar Tickets found.</p>}
      <h4>Ticket activity</h4>
      <ActivityList events={ticket.activity} />
    </article>
  );
}

export function TicketDesk({ selectedId = "" }: { selectedId?: string }) {
  const requestApi = useWorkspaceApi();
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [nextPage, setNextPage] = useState<string | null>(null);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [assignees, setAssignees] = useState<Assignee[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [customerId, setCustomerId] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function refresh(search: string, isCurrent: () => boolean = () => true) {
    const [rows, contacts, staff, alerts] = await Promise.all([
      requestApi<{ items: TicketRow[]; next: string | null }>("/tickets" + search),
      requestApi<Customer[]>("/workspace-data/customers"),
      requestApi<Assignee[]>("/workspace-data/assignees"),
      requestApi<Notification[]>("/workspace-data/notifications"),
    ]);
    if (!isCurrent()) return;
    setTickets(rows.items);
    setNextPage(rows.next);
    setCustomers(contacts);
    setAssignees(staff);
    setNotifications(alerts);
  }

  useEffect(() => {
    let current = true;
    refresh("", () => current).catch(failure => {
      if (current) setError(failure.message);
    });
    return () => { current = false; };
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    let current = true;
    requestApi<Ticket>("/tickets/" + selectedId).then(next => { if (current) setTicket(next); }).catch(failure => {
      if (current) setError(failure.message);
    });
    return () => { current = false; };
  }, [requestApi, selectedId]);

  async function perform(operation: () => Promise<void>, outcome = "") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation();
      setNotice(outcome);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not update Tickets.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function open(id: string, alertId?: string) {
    await perform(async () => {
      setTicket(await requestApi<Ticket>("/tickets/" + id));
      if (alertId) {
        await requestApi("/workspace-data/notifications/" + alertId + "/read", { method: "POST" });
        setNotifications(items => items.filter(item => item.id !== alertId));
      }
    });
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const payload = Object.fromEntries(new FormData(form));
    if (await perform(async () => {
      const row = await requestApi<TicketRow>("/tickets", jsonRequest("POST", payload));
      setTicket(await requestApi<Ticket>("/tickets/" + row.id));
      await refresh(query);
    }, "Ticket created.")) {
      form.reset();
      setCustomerId("");
      setCustomerEmail("");
    }
  }

  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const filters = new URLSearchParams();
    for (const [key, value] of new FormData(event.currentTarget)) if (value) filters.set(key, String(value));
    const search = "?" + filters.toString();
    setQuery(search);
    void perform(() => refresh(search));
  }

  function moreTickets() {
    const search = new URLSearchParams(query);
    if (!nextPage) return;
    search.set("after", nextPage);
    void perform(async () => {
      const page = await requestApi<{ items: TicketRow[]; next: string | null }>("/tickets?" + search.toString());
      const seen = new Set(tickets.map(row => row.id));
      setTickets([...tickets, ...page.items.filter(item => !seen.has(item.id))]);
      setNextPage(page.next);
    });
  }

  return (
    <section className="panel ticket-desk" aria-labelledby="ticket-desk-heading">
      <div className="section-row"><h2 id="ticket-desk-heading">Tickets</h2>
        <button className="secondary" disabled={busy} onClick={() => void perform(() => refresh(query))}>Refresh Tickets</button></div>
      {process.env.NEXT_PUBLIC_SUPPORTFLOW_INBOUND_EMAIL === "1" &&
        <p className="muted">Gmail intake is active for unread messages labeled SupportFlow.</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {notifications.length > 0 && (
        <div className="action-row" aria-label="New Assignments">
          {notifications.map(alert => (
            <button key={alert.id} className="secondary" disabled={busy} onClick={() => void open(alert.ticketId, alert.id)}>
              Assigned: {alert.ticketName}
            </button>
          ))}
        </div>
      )}
      <details className="collapsible" open>
        <summary>New Ticket</summary>
        <form className="field-stack" onSubmit={create}>
          <label>Ticket subject<input name="subject" required maxLength={160} /></label>
          <label>Existing Customer<select value={customerId} name="customerId" onChange={event => {
            setCustomerId(event.target.value);
            setCustomerEmail(customers.find(customer => customer.id === event.target.value)?.email ?? "");
          }}>
            <option value="">New Customer</option>
            {customers.map(customer => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
          </select></label>
          {!customerId && <label>Customer name<input name="customerName" required maxLength={120} /></label>}
          <label>Customer email<input name="customerEmail" type="email" required maxLength={254}
            value={customerEmail} onChange={event => setCustomerEmail(event.target.value)} /></label>
          <label>Ticket description<textarea name="description" rows={3} required maxLength={6000} /></label>
          <p className="muted">Gemini classifies category and priority after the Ticket is created.</p>
          <button className="primary" disabled={busy}>Create Ticket</button>
        </form>
      </details>
      <form className="ticket-filters" onSubmit={filter}>
        <label>Search Tickets<input name="q" maxLength={120} /></label>
        <label>Status filter<select name="status"><option value="">Any status</option><Options values={ticketStatuses} /></select></label>
        <label>Category filter<select name="category"><option value="">Any category</option><Options values={categories} /></select></label>
        <label>Priority filter<select name="priority"><option value="">Any priority</option><Options values={priorities} /></select></label>
        <label>Assignee filter<select name="assignee">
          <option value="">Any assignee</option><option value="unassigned">Unassigned</option>
          {assignees.map(assignee => <option key={assignee.id} value={assignee.id}>{assignee.displayName}</option>)}
        </select></label>
        <button className="secondary" disabled={busy}>Apply filters</button>
      </form>
      <ul className="record-list">
        {tickets.map(row => (
          <li key={row.id}>
            <span><button className="text-button" type="button" disabled={busy} onClick={() => void open(row.id)}>{row.subject}</button>
              <small>{row.customer.name}</small></span>
            <span>{ticketStatuses[row.status]}</span>
            <span>{priorities[row.priority]}</span>
          </li>
        ))}
      </ul>
      {!tickets.length && <p className="muted">No matching Tickets.</p>}
      {nextPage && <button className="secondary" disabled={busy} onClick={moreTickets}>Load more Tickets</button>}
      {ticket && (
        <TicketEditor key={ticket.id} ticket={ticket} assignees={assignees} busy={busy}
          open={open}
          reload={async () => {
            setTicket(await requestApi<Ticket>("/tickets/" + ticket.id));
            await refresh(query);
          }}
          change={(suffix, method, data, outcome) => perform(async () => {
            const path = "/tickets/" + ticket.id;
            await requestApi(path + suffix, jsonRequest(method, data));
            setTicket(await requestApi<Ticket>(path));
            await refresh(query);
          }, outcome)} />
      )}
    </section>
  );
}
