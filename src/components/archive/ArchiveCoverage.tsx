import type { UseQueryResult } from '@tanstack/react-query';
import type { Coverage } from '../../shared/types';
import type { ReviewData } from './types';
import { number } from '../../api';
import { InlineError } from '../ui';

export function ArchiveCoverage({
  coverage: c,
  review,
  setReview,
  reviewQuery,
}: {
  coverage: Coverage;
  review: boolean;
  setReview: (review: boolean) => void;
  reviewQuery: UseQueryResult<ReviewData, Error>;
}) {
  return (
    <section className="panel archive-wide">
      <h2>Archive coverage</h2>
      <p>
        These dates describe available records, not a guarantee that every
        listen was captured.
      </p>
      <div className="coverage-grid">
        <div>
          <strong>{number(c.observations)}</strong>
          <span>Raw observations retained</span>
        </div>
        <div>
          <strong>{number(c.effective)}</strong>
          <span>Events used in reports</span>
        </div>
        <div>
          <strong>{number(c.reconciled)}</strong>
          <span>Overlaps superseded</span>
        </div>
        <div>
          <strong>{number(c.review + c.rejected)}</strong>
          <span>Records to review</span>
        </div>
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Source</th>
              <th>Effective events</th>
              <th>First timestamp (UTC)</th>
              <th>Last timestamp (UTC)</th>
            </tr>
          </thead>
          <tbody>
            {c.sources.map((s) => (
              <tr key={s.source}>
                <td>{s.source}</td>
                <td>{number(s.count)}</td>
                <td>{s.first.replace('T', ' ').slice(0, 19)}</td>
                <td>{s.last.replace('T', ' ').slice(0, 19)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Matching standard records yield to extended records. Ambiguous overlaps
        are retained but excluded from reports. Provisional API events within an
        imported export interval are superseded by that export. A fresh extended
        export is the preferred way to reconcile gaps.
      </p>
      <button onClick={() => setReview(!review)}>
        {review ? 'Hide' : 'Inspect'} review records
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
            !reviewQuery.data.rejected.length && (
              <p>No records require review.</p>
            )}
          <p className="muted">
            Up to 100 entries per category. All original observations and
            rejected records are included in your backup.
          </p>
        </div>
      )}
    </section>
  );
}
