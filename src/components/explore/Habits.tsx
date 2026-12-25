import { Suspense, useState, type CSSProperties } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { DailyTrend, HabitsReport } from '../../shared/types';
import { api, hours, number } from '../../api';
import { isPlainLeftClick, locationSearch, navigation } from '../../navigation';
import { recoveringFromGateway } from '../../lib/gateway-retry';
import { habitsQuery } from './habits-query';
import { counted } from '../../shared/labels';
import { Insights } from '../Insights';
import { QueryFeedback } from '../QueryFeedback';
import {
  EmptySelectionState,
  ErrorBoundary,
  filtersFromQuery,
  type FilteredViewProps,
} from '../ui';
import { lazyWithRetry } from '../../lib/lazy-recovery';
import './habits.css';

const ListeningTrend = lazyWithRetry(() => import('../ListeningTrend'), {
  key: 'habits-trend',
});

const habitsCapabilities = navigation
  .find((item) => item.id === 'explore')!
  .sections.find((item) => item.id === 'habits')!.view.filters;

export function Habits({
  active = true,
  query,
  filters,
  archive,
  recovery,
  onOpenSection,
  hrefForSection,
}: FilteredViewProps & {
  active?: boolean;
  onOpenSection?: (id: string) => void;
  hrefForSection?: (id: string) => string;
}) {
  const [trendOpen, setTrendOpen] = useState(false);
  const habits = useQuery({ ...habitsQuery(query), enabled: active });
  const hasEvents = (habits.data?.summary.events ?? 0) > 0;
  const dailyTrend = useQuery({
    queryKey: ['explore-daily-trend', query],
    queryFn: ({ signal }) =>
      api<DailyTrend>('/api/explore/daily-trend?' + query, { signal }),
    enabled: active && trendOpen && hasEvents,
  });
  if (!active) return null;
  const feedback = (
    <QueryFeedback
      query={habits}
      recoveryLabel={
        recoveringFromGateway(habits)
          ? 'The report is taking longer than expected. Retrying the same selection…'
          : undefined
      }
      layout="dashboard"
    />
  );
  if (!habits.data) return feedback;
  const report = habits.data;
  const { summary: s } = report;
  if (s.events === 0) {
    return (
      <>
        {feedback}
        <EmptySelectionState
          filters={filters ?? report.filters ?? filtersFromQuery(query)}
          capabilities={habitsCapabilities}
          archive={archive}
          resolvedPeriod={report.period}
          recovery={recovery}
        />
      </>
    );
  }
  const sectionHref = (id: string) =>
    hrefForSection
      ? hrefForSection(id)
      : locationSearch({
          tab: 'explore',
          section: id,
          filters: filters ?? report.filters,
        });
  const openSection = (id: string) => (event: React.MouseEvent) => {
    if (!onOpenSection || !isPlainLeftClick(event.nativeEvent)) return;
    event.preventDefault();
    onOpenSection(id);
  };
  return (
    <>
      {feedback}
      <DailyRhythm key={query} report={report} />
      <nav
        className="explore-related-workflows ui-panel"
        aria-label="Related workflows"
      >
        <span className="explore-related-label">Related workflows:</span>
        <a
          className="explore-related-link"
          href={sectionHref('sessions')}
          onClick={openSection('sessions')}
        >
          Continuous sittings in Sessions →
        </a>
        <span className="explore-related-sep" aria-hidden="true">
          ·
        </span>
        <a
          className="explore-related-link"
          href={sectionHref('rediscovery')}
          onClick={openSection('rediscovery')}
        >
          Returning favorites in Rediscovery →
        </a>
      </nav>
      <details
        className="overview-details ui-panel"
        open={trendOpen}
        onToggle={(e) => setTrendOpen(e.currentTarget.open)}
      >
        <summary>
          <span>Listening over time &amp; data notes</span>
          <small>Measured hours · archive context</small>
        </summary>
        {trendOpen && (
          <>
            <div className="overview-detail-stats">
              <span>
                <strong>{number(s.measured_events)}</strong>
                {s.measured_events === 1 ? 'event' : 'events'} with measured
                duration
              </span>
              <span>
                <strong>{number(s.first_observed_artists)}</strong>first
                recorded {s.first_observed_artists === 1 ? 'artist' : 'artists'}{' '}
                in this period
              </span>
              <span>
                <strong>{number(s.longest_observed_streak)}</strong>
                {s.longest_observed_streak === 1 ? 'day' : 'days'} in the
                longest observed streak
              </span>
            </div>
            {s.estimated_events > 0 && (
              <p className="ui-notice">
                {s.estimated_events === 1
                  ? '1 provisional event has a track length'
                  : `${number(s.estimated_events)} provisional events have track lengths`}{' '}
                totaling {hours(s.estimated_ms)} hours. Actual listening
                duration is unknown and excluded from measured time.
              </p>
            )}
            {dailyTrend.error && !dailyTrend.isFetching ? (
              <QueryFeedback query={dailyTrend} />
            ) : !dailyTrend.data ? (
              <p role="status">Loading listening trend…</p>
            ) : (
              <ErrorBoundary tier="widget" name="Listening trend">
                <Suspense
                  fallback={<p role="status">Loading listening trend…</p>}
                >
                  <ListeningTrend daily={dailyTrend.data.daily} />
                </Suspense>
              </ErrorBoundary>
            )}
          </>
        )}
      </details>
      <Insights
        report={report}
        query={query}
        onOpenSection={onOpenSection}
        hrefForSection={sectionHref}
      />
    </>
  );
}

function DailyRhythm({
  report,
}: {
  report: Pick<HabitsReport, 'hours' | 'filters'>;
}) {
  const rows = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    count: report.hours.find((row) => row.hour === hour)?.count || 0,
  }));
  const peak = rows.reduce(
    (best, row) => (row.count > best.count ? row : best),
    rows[0],
  );
  const [hour, setHour] = useState(peak.hour);
  const selected = rows[hour];
  const maximum = Math.max(1, ...rows.map((row) => row.count));
  return (
    <section className="rhythm-stage ui-panel">
      <div className="ui-panel-heading is-section">
        <div>
          <span className="ui-kicker is-row">WHEN YOU LISTEN</span>
          <h2>Your daily rhythm</h2>
        </div>
        <span className="ui-badge">By hour</span>
      </div>
      <div className="rhythm-highlight" aria-live="polite">
        <strong>
          {String(selected.hour).padStart(2, '0')}
          <span>:00</span>
        </strong>
        <div>
          <b>{number(selected.count)}</b>
          <span>
            {selected.count === 1 ? 'recorded event' : 'recorded events'} at
            this hour
          </span>
        </div>
      </div>
      <div
        className="rhythm-bars"
        role="group"
        aria-label="Listening events by hour"
      >
        {rows.map((row) => (
          <button
            key={row.hour}
            aria-label={`${String(row.hour).padStart(2, '0')}:00 · ${counted(row.count, 'recorded event')}`}
            aria-pressed={row.hour === hour}
            onClick={() => setHour(row.hour)}
            style={
              {
                '--bar-height': (row.count / maximum) * 100 + '%',
              } as CSSProperties
            }
          >
            <span />
            <i>{row.hour % 6 === 0 ? String(row.hour).padStart(2, '0') : ''}</i>
          </button>
        ))}
      </div>
      <p className="rhythm-caption">
        Select an hour · All selected days combined
        <br />
        {report.filters.timezone}
      </p>
    </section>
  );
}
