import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../api/endpoints";
import { useAuth } from "../../context/AuthContext";
import type { ScorecardSettings } from "../../types/api";

type Draft = Record<string, string>;

function draftFrom(settings: ScorecardSettings): Draft {
  return Object.fromEntries(settings.criteria.map(({ key, weight }) => [key, String(weight)]));
}

export function ScorecardCard() {
  const { me, handleAuthError } = useAuth();
  const [settings, setSettings] = useState<ScorecardSettings | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api.getScorecard().then((result) => {
      if (!active) return;
      setSettings(result);
      setDraft(draftFrom(result));
    }).catch((err) => {
      if (active && !handleAuthError(err)) {
        setError(err instanceof Error ? err.message : "Could not load the scorecard.");
      }
    });
    return () => { active = false; };
  }, [handleAuthError]);

  const criteria = settings?.criteria ?? [];
  const total = criteria.reduce((sum, criterion) => sum + Number(draft[criterion.key]), 0);
  const valid = total === 100 && criteria.every(({ key }) =>
    /^\d+$/.test(draft[key]) && Number(draft[key]) <= 100
  );
  const changed = criteria.some(({ key, weight }) => Number(draft[key]) !== weight);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || !changed || busy || !me?.admin) return;
    setBusy(true);
    setError("");
    setMessage("");
    const defaults = criteria.every(({ key, default_weight }) => Number(draft[key]) === default_weight);
    const weights = Object.fromEntries(criteria.map(({ key }) => [key, Number(draft[key])]));
    try {
      const updated = await api.updateScorecard(defaults ? null : weights);
      setSettings(updated);
      setDraft(draftFrom(updated));
      setMessage("Scorecard saved.");
    } catch (err) {
      if (!handleAuthError(err)) setError(err instanceof Error ? err.message : "Could not save the scorecard.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel" aria-label="Call scorecard">
      <h2>Call scorecard</h2>
      <p className="help">Weights apply to new and re-analyzed calls. Existing calls keep the rubric used to score them.</p>
      {settings ? (
        <form onSubmit={(event) => void save(event)}>
          <div className="scorecard-settings">
            {criteria.map(({ key, label, description, weight }) => (
              <div className="scorecard-setting" key={key}>
                <label>
                  {label}
                  {me?.admin ? (
                    <input
                      type="number" min="0" max="100" step="1" required disabled={busy}
                      value={draft[key]}
                      onChange={(event) => {
                        setDraft({ ...draft, [key]: event.target.value });
                        setMessage("");
                        setError("");
                      }}
                    />
                  ) : <strong>{weight} pts</strong>}
                </label>
                <p className="help">{description}</p>
              </div>
            ))}
          </div>
          {me?.admin ? (
            <>
              <p className="help" aria-live="polite">
                Total: {total} / 100. Use whole points that add up to 100. Zero disables a criterion.
              </p>
              <div className="scorecard-actions">
                <button className="btn primary" type="submit" disabled={busy || !valid || !changed}>Save weights</button>
                <button className="btn" type="button" disabled={busy} onClick={() => {
                  setDraft(Object.fromEntries(criteria.map(({ key, default_weight }) => [key, String(default_weight)])));
                  setMessage("");
                  setError("");
                }}>Use default weights</button>
              </div>
            </>
          ) : <p className="help">Workspace admins can change weights.</p>}
        </form>
      ) : !error && <p className="meta" role="status">Loading scorecard…</p>}
      {message && <p className="msg" role="status">{message}</p>}
      {error && <p className="msg error" role="alert">{error}</p>}
    </section>
  );
}
