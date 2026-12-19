import { Button } from './ui';
import './query-feedback.css';

export type SkeletonLayout =
  'dashboard' | 'chart' | 'table' | 'cards' | 'story';

export function AnalyticsSkeleton({
  label = 'Calculating your listening statistics…',
  layout = 'chart',
}: {
  label?: string;
  layout?: SkeletonLayout;
}) {
  return (
    <div
      className={'analytics-loading analytics-loading-' + layout}
      role="status"
    >
      <p>{label}</p>
      <div className="analytics-skeleton" aria-hidden="true">
        <div className="skeleton-heading" />
        <div className="skeleton-cards">
          {[0, 1, 2].map((item) => (
            <div className="skeleton-card" key={item}>
              <span />
              <span />
            </div>
          ))}
        </div>
        <div className="skeleton-plot">
          {[0, 1, 2, 3, 4, 5].map((item) => (
            <span key={item} />
          ))}
        </div>
      </div>
    </div>
  );
}

export function QueryFeedback({
  query,
  label,
  layout,
  recoveryLabel,
  enabled = true,
}: {
  query: {
    data: unknown;
    error: Error | null;
    isFetching: boolean;
    isPaused: boolean;
    refetch: () => unknown;
  };
  label?: string;
  layout?: SkeletonLayout;
  recoveryLabel?: string;
  enabled?: boolean;
}) {
  if (!enabled) return null;
  const hasData = query.data !== undefined;
  if (query.isPaused)
    return (
      <>
        <p className="query-update" role="status">
          Waiting for a connection.{hasData && ' Showing previous results.'}
        </p>
        {!hasData && <AnalyticsSkeleton label={label} layout={layout} />}
      </>
    );
  if (query.error && !query.isFetching)
    return (
      <div className="query-error ui-notice is-error" role="alert">
        <div>
          <strong>
            {hasData
              ? "Couldn't update. Showing previous results."
              : "Couldn't load these results."}
          </strong>
          <span>{query.error.message}</span>
        </div>
        <Button onClick={() => void query.refetch()}>Try again</Button>
      </div>
    );
  if (recoveryLabel && query.isFetching)
    return hasData ? (
      <p className="query-update" role="status">
        {recoveryLabel} Showing previous results for this selection.
      </p>
    ) : (
      <AnalyticsSkeleton label={recoveryLabel} layout={layout} />
    );
  if (!hasData) return <AnalyticsSkeleton label={label} layout={layout} />;
  if (query.isFetching)
    return (
      <p className="query-update" role="status">
        <span className="query-update-dot" aria-hidden="true" />
        Updating your listening data…
      </p>
    );
  return null;
}
