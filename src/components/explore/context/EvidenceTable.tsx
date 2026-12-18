import { number } from '../../../api';
import { sentence } from '../format';

export interface EvidenceRow {
  name: string;
  label: string;
  count: number;
}

export interface EvidenceOverflow {
  values: number;
  events: number;
}

export function EvidenceTable({
  summary,
  caption,
  rows,
  more,
  moreLabel,
}: {
  summary: string;
  caption: string;
  rows: EvidenceRow[];
  more: EvidenceOverflow;
  moreLabel: string;
}) {
  return (
    <details className="context-evidence">
      <summary>{summary}</summary>
      <div className="ui-table-scroll">
        <table>
          <caption>{caption}</caption>
          <thead>
            <tr>
              <th scope="col">Export value</th>
              <th scope="col">Counted as</th>
              <th scope="col">Events</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.name}>
                <th scope="row">
                  <code>{row.name}</code>
                </th>
                <td>{row.label}</td>
                <td>{number(row.count)}</td>
              </tr>
            ))}
            {more.values > 0 && (
              <tr>
                <th scope="row">
                  {sentence(more.values, 'less common value')}
                </th>
                <td>{moreLabel}</td>
                <td>{number(more.events)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </details>
  );
}
