import { Fragment, useState } from "react";

interface TooltipState {
  text: string;
  x: number;
  y: number;
}

export function HorizontalBars<T>({
  rows,
  getLabel,
  getValue,
  total,
  barColor,
}: {
  rows: T[];
  getLabel: (row: T) => string;
  getValue: (row: T) => number;
  total: number;
  barColor?: string;
}) {
  const [tip, setTip] = useState<TooltipState | null>(null);
  const max = Math.max(1, ...rows.map(getValue));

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
    <>
      <div className="hbar">
        {rows.map((r, idx) => {
          const label = getLabel(r);
          const v = getValue(r);
          const pct = total ? ` (${Math.round((100 * v) / total)}%)` : "";
          const tipText = `${label}: ${v} call${v === 1 ? "" : "s"}${pct}`;
          return (
            <Fragment key={`${label}-${idx}`}>
              <div className="name" title={label}>
                {label}
              </div>
              <div
                className="track"
                tabIndex={0}
                role="img"
                aria-label={`${label}: ${v} calls${pct}`}
                onMouseMove={(e) => showTip(e.currentTarget, tipText, e.clientX, e.clientY)}
                onFocus={(e) => showTip(e.currentTarget, tipText)}
                onMouseLeave={() => setTip(null)}
                onBlur={() => setTip(null)}
              >
                <div
                  className="fill"
                  style={{
                    width: `${((100 * v) / max).toFixed(1)}%`,
                    ...(barColor ? { background: barColor } : {}),
                  }}
                />
                <span className="val">{`${v}${pct}`}</span>
              </div>
            </Fragment>
          );
        })}
      </div>
      {tip && (
        <div className="tooltip" role="tooltip" style={{ left: tip.x, top: tip.y }}>
          {tip.text}
        </div>
      )}
    </>
  );
}
