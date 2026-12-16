import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ImportPage } from './types';
import { api, number } from '../../api';
import { InlineError } from '../ui';

const pageSize = 20;

export function ImportHistory() {
  const [offset, setOffset] = useState(0);
  // Under the 'archive' key so finished imports and Spotify syncs refresh it.
  const { data, isPending, isFetching, error, refetch } = useQuery({
    queryKey: ['archive', 'imports', offset],
    queryFn: () =>
      api<ImportPage>(`/api/imports?offset=${offset}&limit=${pageSize}`),
    placeholderData: keepPreviousData,
    refetchInterval: 30000,
  });
  return (
    <section className="panel archive-wide">
      <h2>Import history</h2>
      {isPending && !data && <p role="status">Loading import history…</p>}
      {error && (
        <InlineError
          title={
            data
              ? "Couldn't refresh import history."
              : "Couldn't load import history."
          }
          message={error.message}
          onRetry={() => void refetch()}
          retryDisabled={isFetching}
        />
      )}
      {data && data.imports.length === 0 && (
        <p className="muted">No imports recorded yet.</p>
      )}
      {!!data?.imports.length && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>File</th>
                <th>Source</th>
                <th>Records</th>
                <th>Imported</th>
              </tr>
            </thead>
            <tbody>
              {data.imports.map((i) => (
                <tr key={i.id}>
                  <td>{i.name}</td>
                  <td>{i.source}</td>
                  <td>
                    {number(i.records)}
                    {i.rejected ? ` (${i.rejected} rejected)` : ''}
                  </td>
                  <td>{new Date(i.imported_at).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!!data && data.total > pageSize && (
        <div className="pagination">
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
