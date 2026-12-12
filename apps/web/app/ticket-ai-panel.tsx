"use client";

import { useEffect, useState, type FormEvent } from "react";
import { jsonRequest, useWorkspaceApi } from "./api-client";
import { categories, priorities } from "./ticket-types";

type Draft = { id: string; body: string };
type Analysis = {
  latest: { status: "PENDING" | "RUNNING" | "COMPLETED" | "FAILED"; failure: string | null } | null;
  latestSuccess: { result: { category: keyof typeof categories; priority: keyof typeof priorities; sentiment: string; summary: string } } | null;
  draft: Draft | null;
  automation: { state: "PENDING" | "REPLY_READY" | "COMPLETED" | "NEEDS_REVIEW"; failure: string | null } | null;
  attempts: { id: string; status: string; provider: string | null; model: string | null; promptVersion: string; createdAt: string; failure: string | null }[];
  canRetry: boolean;
};

export function TicketAiPanel({ ticketId, onUpdate }: { ticketId: string; onUpdate: () => Promise<void> }) {
  const requestApi = useWorkspaceApi();
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const path = "/tickets/" + ticketId;

  useEffect(() => {
    let current = true;
    requestApi<Analysis>(path + "/analysis").then(next => {
      if (!current) return;
      setAnalysis(next);
      setDraft(next.draft);
    }).catch(failure => {
      if (current) setError(failure instanceof Error ? failure.message : "Could not load Ticket analysis.");
    });
    return () => { current = false; };
  }, [path, requestApi]);

  useEffect(() => {
    if (analysis?.latest?.status !== "RUNNING" && analysis?.latest?.status !== "PENDING" &&
        analysis?.automation?.state !== "PENDING" && analysis?.automation?.state !== "REPLY_READY") return;
    let current = true;
    const timer = setTimeout(() => {
      requestApi<Analysis>(path + "/analysis").then(next => {
        if (!current) return;
        if (analysis?.automation?.state !== next.automation?.state &&
            ["COMPLETED", "NEEDS_REVIEW"].includes(next.automation?.state ?? "")) void onUpdate();
        setAnalysis(next);
      }).catch(() => {
        if (current) setError("Could not refresh Ticket analysis.");
      });
    }, 1000);
    return () => { current = false; clearTimeout(timer); };
  }, [analysis, path, requestApi]);

  async function act(operation: () => Promise<void>, outcome = "") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation();
      setNotice(outcome);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not complete the AI action.");
    } finally {
      setBusy(false);
    }
  }

  function approve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    void act(async () => {
      await requestApi(path + "/drafts/" + draft.id + "/approve", jsonRequest("POST", { body: draft.body }));
      setDraft(null);
      await onUpdate();
    }, "Approved reply recorded.");
  }

  const result = analysis?.latestSuccess?.result;
  return (
    <section className="ticket-ai" aria-label="Ticket AI">
      <h4>Ticket analysis</h4>
      {error && <p className="alert" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {analysis?.latest && (
        <p className="muted">
          {analysis.latest.status === "FAILED" ? "Analysis failed. " + (analysis.latest.failure ?? "")
            : analysis.latest.status === "COMPLETED" ? "Analysis complete" : "Analysis pending"}
        </p>
      )}
      {analysis?.automation && (
        <p className="muted">Automation: {{ PENDING: "classifying and routing", REPLY_READY: "sending customer email",
          COMPLETED: "finished", NEEDS_REVIEW: "needs team review" }[analysis.automation.state]}
          {analysis.automation.failure ? " · " + analysis.automation.failure : ""}</p>
      )}
      {analysis?.automation?.state === "NEEDS_REVIEW" && (
        <button className="secondary" disabled={busy} onClick={() => void act(async () => {
          await requestApi(path + "/automation/retry", { method: "POST" });
          setAnalysis(await requestApi<Analysis>(path + "/analysis"));
        })}>Retry automation</button>
      )}
      {result && (
        <>
          <p>{result.summary}</p>
          <p>Gemini decision: {categories[result.category]} · {priorities[result.priority]} priority</p>
        </>
      )}
      {analysis?.canRetry && (
        <button className="secondary" disabled={busy} onClick={() => void act(async () => {
          await requestApi(path + "/analysis/retry", { method: "POST" });
          setAnalysis(await requestApi<Analysis>(path + "/analysis"));
        })}>{analysis.latest?.status === "FAILED" ? "Retry analysis" : "Rerun analysis"}</button>
      )}
      {!!analysis?.attempts.length && (
        <details className="collapsible">
          <summary>Analysis attempts</summary>
          <ul className="record-list">{analysis.attempts.map(attempt => (
            <li key={attempt.id}><span>{attempt.status.toLowerCase()}
              <small>{[attempt.provider, attempt.model, attempt.promptVersion, new Date(attempt.createdAt).toLocaleString()].filter(Boolean).join(" · ")}</small>
              {attempt.failure && <small>{attempt.failure}</small>}
            </span></li>
          ))}</ul>
        </details>
      )}
      <h4>AI reply draft</h4>
      {draft ? (
        <form className="field-stack" onSubmit={approve}>
          <label>Draft text<textarea aria-label="Draft text" value={draft.body} maxLength={6000} required
            onChange={event => setDraft({ ...draft, body: event.target.value })} /></label>
          <div className="action-row">
            <button className="primary" disabled={busy}>Approve and record</button>
            <button className="secondary" type="button" disabled={busy} onClick={() => void act(async () => {
              await requestApi(path + "/drafts/" + draft.id + "/discard", { method: "POST" });
              setDraft(null);
            }, "Draft discarded.")}>Discard draft</button>
          </div>
        </form>
      ) : (
        <button className="secondary" disabled={busy} onClick={() => void act(async () => {
          setDraft(await requestApi<Draft>(path + "/drafts", { method: "POST" }));
        })}>Generate reply draft</button>
      )}
    </section>
  );
}
