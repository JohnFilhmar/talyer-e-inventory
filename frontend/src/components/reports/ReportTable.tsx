'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui/Button';

export interface ReportColumn<Row> {
  label: string;
  value: (row: Row) => React.ReactNode;
}

interface ReportTableProps<Row> {
  title: string;
  /** Said under the title when the heading alone could be misread. */
  note?: string;
  rows: Row[];
  rowKey: (row: Row) => string;
  /** The first column: what the row is about. */
  heading: ReportColumn<Row>;
  columns: ReportColumn<Row>[];
  empty: string;
  /** Rows shown before "Show all". */
  limit?: number;
}

/** One section of a report: a table, or a card per row on phones. Always a table on paper. */
export function ReportTable<Row>({ title, note, rows, rowKey, heading, columns, empty, limit = 20 }: ReportTableProps<Row>) {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? rows : rows.slice(0, limit);

  return (
    <section className="rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
      <h2 className="break-after-avoid px-4 pt-4 text-lg font-semibold text-black dark:text-gray-100">{title}</h2>
      {note && <p className="break-after-avoid px-4 text-sm text-gray-500">{note}</p>}
      {rows.length === 0 ? (
        <p className="p-4 text-sm text-gray-500">{empty}</p>
      ) : (
        <>
          <ul className="mt-2 divide-y divide-gray-200 lg:hidden print:hidden dark:divide-gray-700">
            {shown.map((row) => (
              <li key={rowKey(row)} className="space-y-1 p-4 text-sm wrap-anywhere">
                <div className="font-medium text-black dark:text-gray-100">{heading.value(row)}</div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
                  {columns.map(({ label, value }) => (
                    <div key={label} className="flex flex-wrap justify-between gap-x-2">
                      <dt className="text-gray-500">{label}</dt>
                      <dd className="text-black dark:text-gray-100">{value(row)}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
          <table className="mt-2 hidden w-full text-sm lg:table print:table print:text-xs">
            <thead>
              <tr className="border-b border-gray-200 text-gray-500 dark:border-gray-700">
                <th scope="col" className="px-4 py-2 text-left font-medium print:px-1">{heading.label}</th>
                {columns.map(({ label }) => (
                  <th key={label} scope="col" className="px-4 py-2 text-right font-medium print:px-1">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 text-black dark:divide-gray-700 dark:text-gray-100">
              {shown.map((row) => (
                <tr key={rowKey(row)} className="break-inside-avoid">
                  <th scope="row" className="px-4 py-2 text-left font-medium wrap-anywhere print:px-1 print:py-1">{heading.value(row)}</th>
                  {columns.map(({ label, value }) => (
                    <td key={label} className="px-4 py-2 text-right tabular-nums print:px-1 print:py-1">{value(row)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > shown.length && (
            <div className="flex flex-wrap items-center gap-3 p-4 text-sm text-gray-500">
              <span>Showing {shown.length} of {rows.length}</span>
              <Button variant="outline" size="sm" className="print:hidden" onClick={() => setShowAll(true)}>Show all</Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export default ReportTable;
