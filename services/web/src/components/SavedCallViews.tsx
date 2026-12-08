import { useState, type FormEvent } from "react";
import { ConfirmDialog, type ConfirmState } from "./ConfirmDialog";
import type { CallStatus } from "../types/api";

export interface CallFilters {
  query: string;
  status: CallStatus | "";
  meaning: boolean;
  source: string;
  rep: string;
  fromDate: string;
  toDate: string;
  severity: "" | "high" | "medium" | "low" | "info";
  tracker: string;
}

interface SavedView extends CallFilters {
  name: string;
}

function readViews(key: string): SavedView[] {
  const data: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
  if (!Array.isArray(data)) return [];
  return data.flatMap((item): SavedView[] => {
    if (!item || typeof item.name !== "string" || typeof item.query !== "string" ||
        typeof item.meaning !== "boolean" || !["", "done", "queued", "processing", "failed"].includes(item.status)) {
      return [];
    }
    const severity = ["", "high", "medium", "low", "info"].includes(item.severity) ? item.severity : "";
    return [{
      name: item.name, query: item.query, meaning: item.meaning, status: item.status as CallStatus | "",
      source: typeof item.source === "string" ? item.source : "",
      rep: typeof item.rep === "string" ? item.rep : "",
      fromDate: typeof item.fromDate === "string" ? item.fromDate : "",
      toDate: typeof item.toDate === "string" ? item.toDate : "",
      severity: severity as CallFilters["severity"], tracker: typeof item.tracker === "string" ? item.tracker : "",
    }];
  });
}

export function SavedCallViews({ storageKey, filters, canSearchMeaning, onApply }: {
  storageKey: string;
  filters: CallFilters;
  canSearchMeaning: boolean;
  onApply: (filters: CallFilters) => void;
}) {
  const [views, setViews] = useState(() => {
    try {
      return readViews(storageKey);
    } catch {
      return [];
    }
  });
  const [name, setName] = useState("");
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const view = views.find((item) => item.name === selected);
  const canSave = Boolean(filters.query.trim() || filters.status || filters.source.trim() || filters.rep.trim() ||
    filters.fromDate || filters.toDate || filters.severity || filters.tracker);
  const meaningHasUnsupportedFilters = Boolean(view?.meaning && (view.status || view.source || view.rep ||
    view.fromDate || view.toDate || view.severity || view.tracker));

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = name.trim();
    if (!title || !canSave) return;
    try {
      const current = readViews(storageKey);
      if (current.some((item) => item.name.toLowerCase() === title.toLowerCase())) {
        setError("A saved view already uses that name.");
        return;
      }
      const next = [...current, { ...filters, query: filters.query.trim(), name: title }];
      localStorage.setItem(storageKey, JSON.stringify(next));
      setViews(next);
      setSelected(title);
      setName("");
      setError("");
    } catch {
      setError("Could not save the view in this browser.");
    }
  }

  function remove(title: string) {
    try {
      const next = readViews(storageKey).filter((item) => item.name !== title);
      localStorage.setItem(storageKey, JSON.stringify(next));
      setViews(next);
      setSelected("");
      setError("");
    } catch {
      setError("Could not remove the view in this browser.");
    }
  }

  return (
    <details className="saved-call-views">
      <summary>Saved views{views.length > 0 && ` (${views.length})`}</summary>
      <p className="meta">Saved in this browser for your account.</p>
      {views.length > 0 && (
        <div className="saved-view-controls">
          <select aria-label="Saved call view" value={selected} onChange={(event) => {
            setSelected(event.target.value);
            setError("");
          }}>
            <option value="">Choose a view</option>
            {views.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
          </select>
          <button className="btn" type="button" disabled={!view || (view.meaning && !canSearchMeaning) || meaningHasUnsupportedFilters}
            onClick={() => view && onApply(view)}>
            Apply view
          </button>
          <button className="btn" type="button" disabled={!view} onClick={() => {
            if (!view) return;
            setConfirm({
              title: "Remove saved view?",
              message: `Remove “${view.name}” from this browser?`,
              confirmLabel: "Remove view",
              danger: true,
              onConfirm: () => remove(view.name),
            });
          }}>Remove view</button>
        </div>
      )}
      {view?.meaning && !canSearchMeaning && <p className="meta">Meaning search is currently unavailable for this workspace.</p>}
      {meaningHasUnsupportedFilters && <p className="meta">This view combines Meaning search with call filters. Apply it in Words mode.</p>}
      <form className="saved-view-controls" onSubmit={save}>
        <input type="text" aria-label="New view name" placeholder="New view name" value={name}
          maxLength={80} onChange={(event) => {
            setName(event.target.value);
            setError("");
          }} />
        <button className="btn" type="submit" disabled={!name.trim() || !canSave}>Save current filters</button>
      </form>
      {!canSave && <p className="meta">Add a search or filter before saving a view.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
    </details>
  );
}
