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
      <div className="ui-table-scroll is-stacked">
        <table className="ui-table-stacked ui-table-stacked-list is-stacked">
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
                <th scope="row" data-label="Export value">
                  <code>{row.name}</code>
                </th>
                <td data-label="Counted as">{row.label}</td>
                <td data-label="Events">{number(row.count)}</td>
              </tr>
            ))}
            {more.values > 0 && (
              <tr>
                <th scope="row" data-label="Export value">
                  {sentence(more.values, 'less common value')}
                </th>
                <td data-label="Counted as">{moreLabel}</td>
                <td data-label="Events">{number(more.events)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </details>
  );
}
