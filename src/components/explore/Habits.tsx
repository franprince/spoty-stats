import { lazy, Suspense, useState, type CSSProperties } from 'react';
import type { DashboardReport, Report } from '../../shared/types';
import { hours, number } from '../../api';
import { Insights } from '../Insights';
import './habits.css';

const ListeningTrend = lazy(() => import('../ListeningTrend'));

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
          <small>Hours listened · data notes</small>
        </summary>
        {trendOpen && (
          <>
            <div className="overview-detail-stats">
              <span>
                <strong>{number(s.measured_events)}</strong>listens with
                recorded duration
              </span>
              <span>
                <strong>{number(s.first_observed_artists)}</strong>new artists
                in this period
              </span>
              <span>
                <strong>{number(s.longest_observed_streak)}</strong>days in your
                longest streak
              </span>
            </div>
            {s.estimated_events > 0 && (
              <p className="notice">
                {number(s.estimated_events)} recent Spotify plays have track
                lengths totaling {hours(s.estimated_ms)} hours, but actual
                listening duration is unknown and excluded from hours listened.
              </p>
            )}
            <Suspense fallback={<p role="status">Loading listening trend…</p>}>
              <ListeningTrend daily={report.daily} />
            </Suspense>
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
          <span>listens at this hour</span>
        </div>
      </div>
      <div className="rhythm-bars" role="group" aria-label="Listens by hour">
        {rows.map((row) => (
          <button
            key={row.hour}
            aria-label={`${String(row.hour).padStart(2, '0')}:00 · ${number(row.count)} listens`}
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
