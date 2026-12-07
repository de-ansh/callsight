import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/endpoints";
import { Chip } from "../components/Chip";
import { StatusTag } from "../components/StatusTag";
import { WeeklyColumns } from "../components/WeeklyColumns";
import { useAuth } from "../context/AuthContext";
import type { CallSummary, TrendsResponse } from "../types/api";
import { fmtDate, shortId } from "../utils/format";

interface OverviewData {
  trends: TrendsResponse;
  calls: CallSummary[];
}

export function OverviewPage() {
  const { handleAuthError } = useAuth();
  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([api.trends(30), api.listCalls({ limit: 6 })])
      .then(([trends, calls]) => {
        if (active) setData({ trends, calls });
      })
      .catch((err) => {
        if (active && !handleAuthError(err)) {
          setError(err instanceof Error ? err.message : "Could not load the overview.");
        }
      });
    return () => {
      active = false;
    };
  }, [attempt, handleAuthError]);

  const totals = data?.trends.totals;
  const metrics = [
    { label: "Calls analyzed", value: totals?.calls },
    { label: "Average call score", value: totals?.avg_score, suffix: "/ 100" },
    { label: "Calls with high flags", value: totals?.calls_with_high },
    { label: "Calls without a next step", value: totals?.calls_without_next_step },
  ];

  return (
    <div className="overview">
      <header className="page-head overview-head">
        <div>
          <h1>Overview</h1>
          <p>Review call activity, coaching scores, and conversations that need attention.</p>
        </div>
        <Link className="btn primary" to="/?add=1">+ Add a call</Link>
      </header>

      {error ? (
        <section className="panel" aria-label="Overview error">
          <p className="error" role="alert">{error}</p>
          <button className="btn" type="button" onClick={() => {
            setError(null);
            setAttempt((value) => value + 1);
          }}>Try again</button>
        </section>
      ) : (
        <>
          <section aria-labelledby="overview-period" aria-busy={!data}>
            <h2 id="overview-period" className="overview-period">Last 30 days</h2>
            <dl className="overview-metrics">
              {metrics.map(({ label, value, suffix }) => (
                <div key={label} className="panel overview-metric">
                  <dt>{label}</dt>
                  <dd>
                    {value ?? "—"}
                    {value != null && suffix && <small>{suffix}</small>}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          {!data ? <p className="meta" role="status">Loading workspace…</p> : (
            <>
              <div className="overview-grid">
                <section className="panel overview-activity" aria-labelledby="overview-activity">
                  <div className="overview-card-head">
                    <h2 id="overview-activity">Weekly activity</h2>
                    <Link to="/trends">View trends →</Link>
                  </div>
                  {totals?.calls ? (
                    <>
                      <p className="meta">Analyzed calls by week</p>
                      <WeeklyColumns rows={data.trends.weekly} />
                    </>
                  ) : <p className="empty">No analyzed calls in this period.</p>}
                </section>

                <section className="panel" aria-labelledby="overview-attention">
                  <div className="overview-card-head">
                    <h2 id="overview-attention">Needs attention</h2>
                    <Link to="/reviews">Open review inbox →</Link>
                  </div>
                  {data.trends.needs_attention.length ? (
                    <ul className="overview-attention">
                      {data.trends.needs_attention.slice(0, 4).map((call) => (
                        <li key={call.id}>
                          <Link to={`/calls/${encodeURIComponent(call.id)}`}>{call.external_id || shortId(call.id)}</Link>
                          <div>
                            {call.high_count > 0 && <Chip severity="high">{call.high_count} high</Chip>}
                            {call.medium_count > 0 && <Chip severity="medium">{call.medium_count} med</Chip>}
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="empty">No flagged conversations in this period.</p>}
                </section>
              </div>

              <section className="panel overview-recent" aria-labelledby="overview-recent">
                <div className="overview-card-head">
                  <h2 id="overview-recent">Recent calls</h2>
                  <Link to="/">View all calls →</Link>
                </div>
                {data.calls.length ? (
                  <div className="table-wrapper" role="region" tabIndex={0} aria-label="Recent calls table">
                    <table>
                      <thead><tr><th>Call</th><th>Status</th><th>Score</th><th className="hide-sm">Added</th></tr></thead>
                      <tbody>
                        {data.calls.map((call) => (
                          <tr key={call.id}>
                            <td>
                              <Link className="callname" to={`/calls/${encodeURIComponent(call.id)}`}>
                                {call.external_id || shortId(call.id)}
                              </Link>
                              <span className="sub">{call.source}</span>
                            </td>
                            <td><StatusTag status={call.status} /></td>
                            <td className="mono">{call.score ?? "—"}</td>
                            <td className="meta hide-sm">{fmtDate(call.created_at)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <p className="empty"><Link to="/?add=1">Import your first call</Link></p>}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
