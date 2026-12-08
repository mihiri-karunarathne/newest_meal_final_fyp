import React, { useState } from 'react';
import { BarChart3, Table as TableIcon } from 'lucide-react';

interface ChartToggleProps {
  title: string;
  caption: string;
  tableCaption: string;
  headers: string[];
  rows: Array<Array<string | number>>;
  children: React.ReactNode;
}

export const ChartToggle: React.FC<ChartToggleProps> = ({
  title,
  caption,
  tableCaption,
  headers,
  rows,
  children,
}) => {
  const [asTable, setAsTable] = useState(false);

  return (
    <section className="panel-card p-6 w-full min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
        <h3 className="text-lg font-bold">{title}</h3>
        <button
          type="button"
          onClick={() => setAsTable((v) => !v)}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-surface-border font-bold text-sm hover:border-ward shrink-0"
          aria-pressed={asTable}
        >
          {asTable ? <BarChart3 size={18} /> : <TableIcon size={18} />}
          {asTable ? 'View as chart' : 'View as table'}
        </button>
      </div>

      {asTable ? (
        <div className="overflow-x-auto w-full">
          <table className="w-full panel-table text-sm">
            <caption className="text-left text-sm panel-muted pb-2">{tableCaption}</caption>
            <thead>
              <tr>
                {headers.map((h) => (
                  <th key={h} scope="col">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  {r.map((cell, j) => (
                    <td key={j}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="w-full min-w-0">{children}</div>
      )}

      <p className="mt-4 text-sm panel-muted border-t border-surface-border pt-3">{caption}</p>
    </section>
  );
};
