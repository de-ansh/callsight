import { useState } from "react";

export interface WeeklyRow {
  week: string;
  calls: number;
  calls_with_high: number;
}

const fmtWeek = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

export function WeeklyColumns({ rows }: { rows: WeeklyRow[] }) {
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  const max = Math.max(1, ...rows.map((r) => r.calls));
  const keep = new Set([0, Math.floor((rows.length - 1) / 2), rows.length - 1]);

  const showTip = (el: HTMLElement, text: string, clientX?: number, clientY?: number) => {
    const r = el.getBoundingClientRect();
    const x = clientX || r.left + r.width / 2;
    const y = clientY || r.top;
    setTip({
      text,
      x: Math.min(x + 12, window.innerWidth - 250),
      y: Math.max(8, y - 34),
    });
  };

  return (
    <div>
      <div className="cols">
        {rows.map((r) => {
          const weekLabel = fmtWeek(r.week);
          const tipText = `Week of ${weekLabel}: ${r.calls} call${r.calls === 1 ? "" : "s"}, ${r.calls_with_high} with a high flag`;
          return (
            <div
              key={r.week}
              className="col"
              tabIndex={0}
              role="img"
              aria-label={`Week of ${weekLabel}: ${r.calls} calls, ${r.calls_with_high} with a high-severity flag`}
              onMouseMove={(e) => showTip(e.currentTarget, tipText, e.clientX, e.clientY)}
              onFocus={(e) => showTip(e.currentTarget, tipText)}
              onMouseLeave={() => setTip(null)}
              onBlur={() => setTip(null)}
            >
              <span style={{ height: `${((100 * r.calls) / max).toFixed(1)}%` }} />
            </div>
          );
        })}
      </div>
      <div className="cols-axis" aria-hidden="true">
        {rows.map((r, i) => (
          <span key={r.week}>{keep.has(i) ? fmtWeek(r.week) : ""}</span>
        ))}
      </div>
      {tip && (
        <div className="tooltip" role="tooltip" style={{ left: tip.x, top: tip.y }}>
          {tip.text}
        </div>
      )}
    </div>
  );
}
