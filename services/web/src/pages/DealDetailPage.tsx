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
      <p className="meta" style={{ margin: "-8px 0 16px" }}>
        {`${deal.stage ? `Stage ${deal.stage} · ` : ""}${deal.amount != null ? `Amount ${money(deal.amount)} · ` : ""}${deal.calls} call${deal.calls === 1 ? "" : "s"}${deal.avg_score == null ? "" : ` · average score ${deal.avg_score}`}`}
      </p>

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
                      <Link to={`/calls/${encodeURIComponent(c.id)}`}>{c.external_id || shortId(c.id)}</Link>
                    </td>
                    <td className="meta">{fmtDate(c.created_at)}</td>
                    <td>{c.score == null ? "–" : String(c.score)}</td>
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
