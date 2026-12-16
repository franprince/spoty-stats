import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Coverage } from '../../shared/types';
import { formatSource } from '../../shared/labels';
import type { ReviewData } from './types';
import { api, number } from '../../api';
import { InlineError } from '../ui';
import './archive.css';

export function ArchiveCoverage({ coverage: c }: { coverage: Coverage }) {
  const [review, setReview] = useState(false);
  const reviewQuery = useQuery({
    queryKey: ['review'],
    queryFn: () => api<ReviewData>('/api/review'),
    enabled: review,
  });
  return (
    <section className="panel archive-wide">
      <h2>Archive coverage</h2>
      <p>
        These dates describe available records, not a guarantee that every
        listen was captured.
      </p>
      <div className="coverage-grid">
        <div>
          <strong>{number(c.observations ?? 0)}</strong>
          <span>Total imported records</span>
        </div>
        <div>
          <strong>{number(c.effective ?? 0)}</strong>
          <span>Listens in reports</span>
        </div>
        <div>
          <strong>{number(c.reconciled ?? 0)}</strong>
          <span>Duplicates merged</span>
        </div>
        <div>
          <strong>{number((c.review ?? 0) + (c.rejected ?? 0))}</strong>
          <span>Items to review</span>
        </div>
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Source</th>
              <th>Listens in reports</th>
              <th>First listen (UTC)</th>
              <th>Last listen (UTC)</th>
            </tr>
          </thead>
          <tbody>
            {(c.sources ?? []).map((s) => (
              <tr key={s.source}>
                <td>{formatSource(s.source)}</td>
                <td>{number(s.count)}</td>
                <td>{s.first.replace('T', ' ').slice(0, 19)}</td>
                <td>{s.last.replace('T', ' ').slice(0, 19)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        When multiple files cover the same time period, detailed extended
        exports take priority over standard exports and recent Spotify plays.
        Unclear overlaps are kept safe but left out of reports until reviewed.
        Importing a fresh extended export is the best way to fill gaps.
      </p>
      <button onClick={() => setReview(!review)}>
        {review ? 'Hide' : 'Inspect'} items to review
      </button>
      {review && (
        <div className="review-list">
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
            !reviewQuery.data.rejected.length && <p>No items need review.</p>}
          <p className="muted">
            Up to 100 entries per category. All original imported entries and
            skipped rows are included in your backup.
          </p>
        </div>
      )}
    </section>
  );
}
