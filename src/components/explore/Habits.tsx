import { Suspense, useState, type CSSProperties } from 'react';
import type { DashboardReport, Report } from '../../shared/types';
import { hours, number } from '../../api';
import { counted } from '../../shared/labels';
import { Insights } from '../Insights';
import { ErrorBoundary } from '../ui';
import { lazyWithRetry } from '../../lib/lazy-recovery';
import './habits.css';

const ListeningTrend = lazyWithRetry(() => import('../ListeningTrend'), {
  key: 'habits-trend',
});

export function Habits({ report, query }: { report: Report; query: string }) {
  const [trendOpen, setTrendOpen] = useState(false);
  const { summary: s } = report;
  return (
    <>
      <DailyRhythm report={report} />
      <details
        className="overview-details panel"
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
              <p className="notice">
                {s.estimated_events === 1
                  ? '1 provisional event has a track length'
                  : `${number(s.estimated_events)} provisional events have track lengths`}{' '}
                totaling {hours(s.estimated_ms)} hours. Actual listening
                duration is unknown and excluded from measured time.
              </p>
            )}
            <ErrorBoundary tier="widget" name="Listening trend">
              <Suspense
                fallback={<p role="status">Loading listening trend…</p>}
              >
                <ListeningTrend daily={report.daily} />
              </Suspense>
            </ErrorBoundary>
          </>
        )}
      </details>
      <Insights report={report} query={query} />
    </>
  );
}

function DailyRhythm({ report }: { report: DashboardReport }) {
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
    <section className="rhythm-stage panel">
      <div className="section-heading">
        <div>
          <span className="eyebrow">WHEN YOU LISTEN</span>
          <h2>Your daily rhythm</h2>
        </div>
        <span className="badge">By hour</span>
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
