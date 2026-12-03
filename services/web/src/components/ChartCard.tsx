import { useState, type ReactNode } from "react";

export interface TableColumn<T> {
  header: string;
  render: (row: T) => ReactNode;
}

export function ChartCard<T>({
  title,
  subtitle,
  rows,
  columns,
  children,
}: {
  title: string;
  subtitle: string;
  rows: T[];
  columns: Array<TableColumn<T>>;
  children: ReactNode;
}) {
  const [showTable, setShowTable] = useState(false);

  return (
    <section className="panel" aria-label={title}>
      <div className="chart-head">
        <h2>{title}</h2>
        <span className="meta">{subtitle}</span>
        <button
          type="button"
          className="linkish"
          onClick={() => setShowTable((prev) => !prev)}
        >
          {showTable ? "Show as chart" : "Show as table"}
        </button>
      </div>
      {!rows.length ? (
        <p className="empty">Nothing in this period.</p>
      ) : (
        <>
          <div hidden={showTable}>{children}</div>
          <div className="table-wrapper" hidden={!showTable}>
            <table>
              <thead>
                <tr>
                  {columns.map((c) => (
                    <th key={c.header}>{c.header}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => (
                  <tr key={idx}>
                    {columns.map((c) => (
                      <td key={c.header}>{c.render(row)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
