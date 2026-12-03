import { useState, type FormEvent } from "react";
import { api } from "../../api/endpoints";
import { useAuth } from "../../context/AuthContext";
import type { TrackerConfig } from "../../types/api";

function trackersToText(trackers: TrackerConfig[]): string {
  return trackers
    .map((t) => (t.phrases.length === 1 && t.phrases[0] === t.name ? t.name : `${t.name}: ${t.phrases.join(", ")}`))
    .join("\n");
}

function parseTrackers(raw: string): TrackerConfig[] {
  return raw
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const at = l.indexOf(":");
      const name = (at < 0 ? l : l.slice(0, at)).trim();
      const phrases =
        at < 0
          ? [name]
          : l
              .slice(at + 1)
              .split(",")
              .map((p) => p.trim())
              .filter(Boolean);
      return { name, phrases };
    });
}

export function TrackersCard({ initialTrackers }: { initialTrackers: TrackerConfig[] }) {
  const { handleAuthError } = useAuth();
  const [text, setText] = useState(() => trackersToText(initialTrackers));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; isError: boolean }>({ text: "", isError: false });

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg({ text: "Saving…", isError: false });
    try {
      const parsed = parseTrackers(text);
      const saved = await api.updateSettings({ trackers: parsed });
      setText(trackersToText(saved.trackers));
      setMsg({
        text: `Saved ${saved.trackers.length} tracker(s). They apply to every call, past ones included.`,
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
    <form className="panel narrow" style={{ marginTop: 16 }} onSubmit={handleSubmit}>
      <h2>Trackers</h2>
      <p className="help">
        Topics to watch for on every call. One per line: a name, a colon, then the phrases that count, separated by
        commas. Whole words, any case.
      </p>
      <label htmlFor="trackers">Trackers</label>
      <textarea
        id="trackers"
        style={{ minHeight: 140, fontFamily: "inherit" }}
        placeholder={"Security: security review, SOC 2, pen test\nDiscount: discount, cheaper, lower price\nROI"}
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
