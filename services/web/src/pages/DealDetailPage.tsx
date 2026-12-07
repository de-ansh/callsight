import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api/endpoints";
import { Chip } from "../components/Chip";
import { useAuth } from "../context/AuthContext";
import type { DealDetail } from "../types/api";
import { fmtDate, money, shortId } from "../utils/format";

export function DealDetailPage() {
  const { id } = useParams();
  const { handleAuthError } = useAuth();
  const [deal, setDeal] = useState<DealDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let active = true;
    api
      .getDeal(id)
      .then((d) => {
        if (active) {
          setDeal(d);
          setError(null);
        }
      })
      .catch((err) => {
        if (active && !handleAuthError(err)) {
          setError(err instanceof Error ? err.message : "Failed to load deal");
        }
      });
    return () => {
      active = false;
    };
  }, [id, handleAuthError]);

  if (error) {
    return (
      <>
        <Link to="/deals">← All deals</Link>
        <p className="error">{error}</p>
      </>
    );
  }
  if (!deal) return <p className="meta">Loading…</p>;

  return (
    <>
      <Link to="/deals">← All deals</Link>
      <div className="page-head" style={{ marginTop: 8 }}>
        <h1>{deal.name}</h1>
        {deal.source !== "manual" && <Chip severity="info">{deal.source}</Chip>}
      </div>

      <div className="tiles">
        <div className="panel tile">
          <div className="num" style={{ fontSize: 20 }}>
            {deal.stage || "–"}
          </div>
          <div className="lbl">Stage</div>
        </div>
        <div className="panel tile">
          <div className="num" style={{ fontSize: 20 }}>
            {money(deal.amount)}
          </div>
          <div className="lbl">Amount</div>
        </div>
        <div className="panel tile">
          <div className="num" style={{ fontSize: 20 }}>
            {String(deal.calls)}
          </div>
          <div className="lbl">Linked calls</div>
        </div>
        <div className="panel tile">
          <div className="num" style={{ fontSize: 20 }}>
            {deal.avg_score == null ? "–" : String(deal.avg_score)}
          </div>
          <div className="lbl">Average score</div>
        </div>
      </div>

      {deal.risks.length > 0 && (
        <section className="panel" aria-label="Warnings" style={{ marginBottom: 16 }}>
          <h2>Warnings</h2>
          <ul className="risks">
            {deal.risks.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel" aria-label="Calls">
        <h2>Calls</h2>
        {deal.call_list.length ? (
          <div className="table-wrapper" role="region" tabIndex={0} aria-label="Deal calls">
            <table>
              <thead>
                <tr>
                  <th>Call</th>
                  <th>Added</th>
                  <th>Score</th>
                  <th>Summary</th>
                </tr>
              </thead>
              <tbody>
                {deal.call_list.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link className="callname" to={`/calls/${encodeURIComponent(c.id)}`}>
                        {c.external_id || shortId(c.id)}
                      </Link>
                    </td>
                    <td className="meta">{fmtDate(c.created_at)}</td>
                    <td className="mono">{c.score == null ? "–" : String(c.score)}</td>
                    <td>{c.summary || "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty">No calls linked yet. Open a call and pick this deal.</p>
        )}
      </section>
    </>
  );
}
