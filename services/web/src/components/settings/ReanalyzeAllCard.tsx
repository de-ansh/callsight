import { useEffect, useRef, useState } from "react";
import { api } from "../../api/endpoints";
import { useAuth } from "../../context/AuthContext";
import { ConfirmDialog, type ConfirmState } from "../ConfirmDialog";

export function ReanalyzeAllCard() {
  const { handleAuthError } = useAuth();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; isError: boolean }>({ text: "", isError: false });
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const poll = async (total: number) => {
    try {
      const { pending } = await api.reanalysisProgress();
      setMsg({
        text: pending ? `Re-analyzing… ${total - pending} of ${total} done.` : `Done: ${total} call(s) re-analyzed.`,
        isError: false,
      });
      if (pending) {
        timerRef.current = window.setTimeout(() => {
          void poll(total);
        }, 2000);
      } else {
        setBusy(false);
      }
    } catch (err) {
      if (!handleAuthError(err)) {
        setMsg({ text: err instanceof Error ? err.message : "Failed to check progress", isError: true });
        setBusy(false);
      }
    }
  };

  const start = async () => {
    setBusy(true);
    try {
      const r = await api.startReanalysisAll();
      await poll(r.marked);
    } catch (err) {
      if (!handleAuthError(err)) {
        setMsg({ text: err instanceof Error ? err.message : "Failed to start re-analysis", isError: true });
        setBusy(false);
      }
    }
  };

  return (
    <section className="panel narrow" style={{ marginTop: 16 }}>
      <h2>Re-analyze all calls</h2>
      <p className="help">
        Apply the current competitor list, rules and model to every finished call, for example after changing
        competitors. Runs in the background.
      </p>
      <div style={{ marginTop: 12 }}>
        <button
          className="btn"
          type="button"
          disabled={busy}
          onClick={() =>
            setConfirmState({
              title: "Re-analyze all calls?",
              message: "Re-analyze every finished call with the current settings? Existing insights are replaced.",
              confirmLabel: "Re-analyze all",
              onConfirm: start,
            })
          }
        >
          Re-analyze all calls
        </button>
      </div>
      <div className={msg.isError ? "msg error" : "msg"} role="status">
        {msg.text}
      </div>
      <ConfirmDialog state={confirmState} onClose={() => setConfirmState(null)} />
    </section>
  );
}
