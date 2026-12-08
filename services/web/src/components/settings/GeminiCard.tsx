import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api } from "../../api/endpoints";
import { useAuth } from "../../context/AuthContext";
import type { GeminiSettings } from "../../types/api";
import { Chip } from "../Chip";
import { ConfirmDialog, type ConfirmState } from "../ConfirmDialog";

export function GeminiCard() {
  const { me, handleAuthError, refreshMe } = useAuth();
  const [status, setStatus] = useState<GeminiSettings | null>(null);
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [msg, setMsg] = useState<{ text: string; isError: boolean }>({ text: "", isError: false });

  const load = useCallback(async () => {
    try {
      const s = await api.getGeminiSettings();
      setStatus(s);
      setModel(s.model);
    } catch (err) {
      if (!handleAuthError(err)) {
        setMsg({ text: err instanceof Error ? err.message : "Failed to load Gemini settings", isError: true });
      }
    }
  }, [handleAuthError]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg({ text: apiKey.trim() ? "Checking key with Gemini…" : "Saving…", isError: false });
    try {
      const payload: { api_key?: string; model?: string } = { model: model.trim() };
      if (apiKey.trim()) payload.api_key = apiKey.trim();
      const updated = await api.updateGeminiSettings(payload);
      setStatus(updated);
      setModel(updated.model);
      setApiKey("");
      if (payload.api_key) {
        await refreshMe();
      }
      setMsg({
        text: payload.api_key
          ? `Gemini key saved (${updated.model}). Applies to calls analyzed from now on.`
          : `Saved Gemini model (${updated.model}).`,
        isError: false,
      });
    } catch (err) {
      if (!handleAuthError(err)) {
        setMsg({ text: err instanceof Error ? err.message : "Failed to save Gemini settings", isError: true });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    setBusy(true);
    setMsg({ text: "Removing…", isError: false });
    try {
      const updated = await api.updateGeminiSettings({ api_key: "" });
      setStatus(updated);
      setModel(updated.model);
      setApiKey("");
      await refreshMe();
      setMsg({ text: "Gemini API key removed.", isError: false });
    } catch (err) {
      if (!handleAuthError(err)) {
        setMsg({ text: err instanceof Error ? err.message : "Failed to remove key", isError: true });
      }
    } finally {
      setBusy(false);
    }
  };

  const isOn = Boolean(status?.configured || status?.env_configured);

  return (
    <section className="panel" aria-label="Gemini LLM">
      <h2>
        Gemini LLM {isOn ? <Chip severity="info">on</Chip> : null}
      </h2>
      <p className="help">
        Optional AI analysis using your Gemini API key (unphrased objections, sentiment shifts, summaries, follow-up
        email drafts, and semantic search by meaning). Your key is encrypted at rest with{" "}
        <code>CALLSIGHT_SECRET_KEY</code>.
      </p>

      {!status ? (
        <p className="meta">Loading…</p>
      ) : me?.admin ? (
        <form onSubmit={handleSave}>
          <label htmlFor="gemini-model">Model</label>
          <input
            type="text"
            id="gemini-model"
            maxLength={80}
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={status.default_model}
          />
          <label htmlFor="gemini-key">Gemini API key</label>
          <input
            type="password"
            id="gemini-key"
            maxLength={256}
            autoComplete="off"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={
              status.configured
                ? "Saved for this organization. Paste a new key to replace it"
                : status.env_configured
                  ? "Using server environment key. Paste one to override for this organization"
                  : "AIza…"
            }
          />
          <div className="row-actions">
            <button className="btn primary" type="submit" disabled={busy}>
              Save
            </button>
            {status.configured && (
              <button
                className="btn"
                type="button"
                disabled={busy}
                onClick={() =>
                  setConfirmState({
                    title: "Remove Gemini API key?",
                    message:
                      "Remove this organization's Gemini API key? Calls analyzed afterwards will fall back to the server LLM setting.",
                    confirmLabel: "Remove key",
                    danger: true,
                    onConfirm: handleRemove,
                  })
                }
              >
                Remove key
              </button>
            )}
          </div>
        </form>
      ) : (
        <p className="meta">
          {status.configured
            ? `Configured for this organization (${status.model}).`
            : status.env_configured
              ? `Configured on the server (${status.model}).`
              : "An administrator can add a Gemini API key."}
        </p>
      )}

      <div className={msg.isError ? "msg error" : "msg"} role="status">
        {msg.text}
      </div>
      <ConfirmDialog state={confirmState} onClose={() => setConfirmState(null)} />
    </section>
  );
}
