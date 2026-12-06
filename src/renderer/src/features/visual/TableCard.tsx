import type { ReactNode } from 'react';
import { barColumn, numberIn, type TableData } from './tables.ts';
import './visual.css';

/** A reply's table as a real table, with inline bars when one column is numbers (code-organisation §5.3 visual hub). */
export function TableCard({ table, render }: { readonly table: TableData; readonly render: (text: string, key: string) => ReactNode }) {
  const column = barColumn(table);
  const values = column === undefined ? [] : table.rows.map(row => numberIn(row[column] ?? '') ?? 0);
  const max = Math.max(1, ...values);
  return (
    <div className="visual-table-card">
      <div className="visual-table-scroll">
        <table className="visual-table">
          <thead>
            <tr>{table.header.map((cell, index) => <th key={index} scope="col">{render(cell, `h-${index}`)}</th>)}</tr>
          </thead>
          <tbody>
            {table.rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, index) => (
                  <td key={index} className={index === column ? 'visual-number' : undefined}>
                    {render(cell, `c-${rowIndex}-${index}`)}
                    {index === column && (
                      <span className="visual-bar" aria-hidden="true"><span style={{ width: `${Math.round((values[rowIndex]! / max) * 100)}%` }} /></span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
