import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Coverage } from '../../shared/types';
import { formatSource } from '../../shared/labels';
import type { ReviewData } from './types';
import { api, number } from '../../api';
import { Button, Empty, InlineError } from '../ui';
import './archive.css';

export function ArchiveCoverage({ coverage: c }: { coverage: Coverage }) {
  const [review, setReview] = useState(false);
  const reviewListId = useId();
  const sources = c.sources ?? [];
  const reviewCount = (c.review ?? 0) + (c.rejected ?? 0);
  const reviewQuery = useQuery({
    queryKey: ['review'],
    queryFn: () => api<ReviewData>('/api/review'),
    enabled: review && reviewCount > 0,
  });
  return (
    <section className="ui-panel">
      <h2>Archive coverage</h2>
      <p>
        These dates describe available records, not a guarantee that every
        listen was captured.
      </p>
      <div className="coverage-grid">
        <div>
          <strong>{number(c.observations ?? 0)}</strong>
          <span>Raw observations retained</span>
        </div>
        <div>
          <strong>{number(c.effective ?? 0)}</strong>
          <span>Events used in reports</span>
        </div>
        <div>
          <strong>{number(c.reconciled ?? 0)}</strong>
          <span>Overlaps superseded</span>
        </div>
        <div>
          <strong>{number(reviewCount)}</strong>
          <span>Records to review</span>
        </div>
      </div>
      {sources.length === 0 ? (
        <Empty title="No listening sources recorded yet.">
          Import a Spotify export or connect Spotify to see source coverage
          here.
        </Empty>
      ) : (
        <div className="ui-table-scroll is-stacked">
          <table className="ui-table-stacked ui-table-stacked-list is-stacked">
            <thead>
              <tr>
                <th>Source</th>
                <th>Effective events</th>
                <th>First timestamp (UTC)</th>
                <th>Last timestamp (UTC)</th>
              </tr>
            </thead>
            <tbody>
              {sources.map((s) => (
                <tr key={s.source}>
                  <td data-label="Source">{formatSource(s.source)}</td>
                  <td data-label="Effective events">{number(s.count)}</td>
                  <td data-label="First timestamp (UTC)">
                    {s.first.replace('T', ' ').slice(0, 19)}
                  </td>
                  <td data-label="Last timestamp (UTC)">
                    {s.last.replace('T', ' ').slice(0, 19)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p>
        Matching standard records yield to extended records. Ambiguous overlaps
        are retained but excluded from reports. Provisional API events within an
        imported export interval are superseded by that export. A fresh extended
        export is the preferred way to reconcile gaps.
      </p>
      {reviewCount > 0 && (
        <>
          <Button
            variant="secondary"
            aria-expanded={review}
            aria-controls={reviewListId}
            onClick={() => setReview(!review)}
          >
            {review ? 'Hide' : 'Inspect'} review records
          </Button>
          {review && (
            <div id={reviewListId} className="review-list">
              {reviewQuery.isPending && <p role="status">Loading…</p>}
              {reviewQuery.error && (
                <InlineError
                  title="Couldn't load review records."
                  message={reviewQuery.error.message}
                  onRetry={() => void reviewQuery.refetch()}
                  retryDisabled={reviewQuery.isFetching}
                />
              )}
              {reviewQuery.data?.ambiguous.map((r, i) => (
                <p key={i}>
                  <strong>
                    {r.title} — {r.artist}
                  </strong>
                  <br />
                  {r.reason}
                </p>
              ))}
              {reviewQuery.data?.rejected.map((r, i) => (
                <p key={'r' + i}>
                  <strong>
                    {r.name}, row {r.row_number + 1}
                  </strong>
                  <br />
                  {r.reason}
                </p>
              ))}
              {reviewQuery.data &&
                !reviewQuery.data.ambiguous.length &&
                !reviewQuery.data.rejected.length && (
                  <p>No records require review.</p>
                )}
              {reviewQuery.data && (
                <p className="ui-muted">
                  Up to 100 entries per category. All original observations and
                  rejected records are included in your backup.
                </p>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
