import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ImportPage } from './types';
import { api, number } from '../../api';
import { InlineError } from '../ui';

const pageSize = 20;

export function ImportHistory() {
  const [offset, setOffset] = useState(0);
  // Under the 'archive' key so finished imports and Spotify syncs refresh it.
  const { data, isFetching, error, refetch } = useQuery({
    queryKey: ['archive', 'imports', offset],
    queryFn: () =>
      api<ImportPage>(`/api/imports?offset=${offset}&limit=${pageSize}`),
    placeholderData: keepPreviousData,
    refetchInterval: 30000,
  });
  return (
    <section className="ui-panel archive-wide">
      <h2>Import history</h2>
      {/* Only a failed first load: a failed background refetch keeps the
          rows already shown without a banner. */}
      {error && !data && (
        <InlineError
          title="Couldn't load import history."
          message={error.message}
          onRetry={() => void refetch()}
          retryDisabled={isFetching}
        />
      )}
      <div className="ui-table-scroll is-stacked">
        <table className="ui-table-stacked ui-table-stacked-list is-stacked">
          <thead>
            <tr>
              <th>File</th>
              <th>Source</th>
              <th>Records</th>
              <th>Imported</th>
            </tr>
          </thead>
          <tbody>
            {data?.imports.map((i) => (
              <tr key={i.id}>
                <td data-label="File">{i.name}</td>
                <td data-label="Source">{i.source}</td>
                <td data-label="Records">
                  {number(i.records)}
                  {i.rejected ? ` (${i.rejected} rejected)` : ''}
                </td>
                <td data-label="Imported">
                  {new Date(i.imported_at).toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!!data && data.total > pageSize && (
        <div className="ui-table-pagination">
          <button
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - pageSize))}
          >
            Previous
          </button>
          <span>
            {`${offset + 1}–${Math.min(offset + pageSize, data.total)} of ${number(data.total)}`}
          </span>
          <button
            disabled={offset + pageSize >= data.total}
            onClick={() => setOffset(offset + pageSize)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
