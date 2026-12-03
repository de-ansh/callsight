import { useState, type FormEvent } from "react";
import { api } from "../../api/endpoints";
import { useAuth } from "../../context/AuthContext";

export function CompetitorsCard({ initialCompetitors }: { initialCompetitors: string[] }) {
  const { handleAuthError } = useAuth();
  const [text, setText] = useState(() => initialCompetitors.join("\n"));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; isError: boolean }>({ text: "", isError: false });

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg({ text: "Saving…", isError: false });
    try {
      const competitors = text
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
      const saved = await api.updateSettings({ competitors });
      setText(saved.competitors.join("\n"));
      setMsg({
        text: `Saved ${saved.competitors.length} competitor name(s). They apply to calls analyzed from now on.`,
        isError: false,
      });
    } catch (err) {
      if (!handleAuthError(err)) {
        setMsg({ text: err instanceof Error ? err.message : "Failed to save", isError: true });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="panel narrow" onSubmit={handleSubmit}>
      <h2>Competitors</h2>
      <p className="help">
        One name per line. Calls that mention them are flagged, including spellings like “Acme call” for AcmeCall.
      </p>
      <label htmlFor="competitors">Competitor names</label>
      <textarea
        id="competitors"
        style={{ minHeight: 140 }}
        placeholder={"Gong\nChorus\nAcmeCall"}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div style={{ marginTop: 12 }}>
        <button className="btn primary" type="submit" disabled={busy}>
          Save
        </button>
      </div>
      <div className={msg.isError ? "msg error" : "msg"} role="status">
        {msg.text}
      </div>
    </form>
  );
}
