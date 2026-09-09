import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Report } from '../shared/types';
import { hours, number } from '../api';

export function Overview({ report }: { report: Report }) {
  const { summary: s } = report;
  const monthly = report.daily.length > 180;
  const buckets = new Map<
    string,
    { date: string; hours: number; events: number }
  >();
  for (const day of report.daily) {
    const date = monthly ? day.date.slice(0, 7) : day.date;
    const item = buckets.get(date) || { date, hours: 0, events: 0 };
    item.hours += day.measured_ms / 3600000;
    item.events += day.count;
    buckets.set(date, item);
  }
  const data = [...buckets.values()].map((d) => ({
    ...d,
    hours: Math.round(d.hours * 100) / 100,
  }));
  return (
    <>
      <div className="metric-grid">
        <article className="metric">
          <span>Measured listening</span>
          <strong>
            {hours(s.measured_ms)}
            <small> hrs</small>
          </strong>
          <p>{number(s.measured_events)} events with actual duration</p>
        </article>
        <article className="metric">
          <span>Listening events</span>
          <strong>{number(s.events)}</strong>
          <p>
            {number(s.unique_tracks)} track identities ·{' '}
            {number(s.unique_artists)} credited artists
          </p>
        </article>
        <article className="metric">
          <span>Active recorded days</span>
          <strong>{number(s.active_days)}</strong>
          <p>Longest observed streak: {s.longest_observed_streak} days</p>
        </article>
        <article className="metric">
          <span>Reported skip rate</span>
          <strong>
            {s.known_skips
              ? ((s.skipped / s.known_skips) * 100).toFixed(1) + '%'
              : 'Unknown'}
          </strong>
          <p>{number(s.known_skips)} events carry a skip flag</p>
        </article>
      </div>
      {s.estimated_events > 0 && (
        <p className="notice">
          {number(s.estimated_events)} provisional events have track lengths
          totaling {hours(s.estimated_ms)} hours. Actual listening duration is
          unknown; these estimates are excluded from measured time.
        </p>
      )}
      <section className="panel">
        <div className="section-heading">
          <div>
            <h2>Your listening over time</h2>
            <p>
              {monthly ? 'Monthly' : 'Daily'} measured hours · empty periods
              mean no records
            </p>
          </div>
          <span className="badge">From your history</span>
        </div>
        <div
          className="chart"
          role="img"
          aria-label="Measured listening hours over the selected period"
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={data}
              margin={{ top: 15, right: 15, bottom: 0, left: 0 }}
            >
              <defs>
                <linearGradient id="listening-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#9fe870" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#9fe870" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#29332d" vertical={false} />
              <XAxis
                dataKey="date"
                tick={{ fill: '#9faea4', fontSize: 11 }}
                minTickGap={40}
              />
              <YAxis tick={{ fill: '#9faea4', fontSize: 11 }} width={45} />
              <Tooltip
                contentStyle={{
                  background: '#17221b',
                  border: '1px solid #3a4b3e',
                  borderRadius: 10,
                }}
              />
              <Area
                type="monotone"
                dataKey="hours"
                name="Hours"
                stroke="#9fe870"
                fill="url(#listening-fill)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>
      <div className="two-columns">
        <section className="panel">
          <h2>When you listen</h2>
          <p>
            Events by local source timestamp hour · {report.filters.timezone}
          </p>
          <div
            className="chart small"
            role="img"
            aria-label="Listening events by hour"
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={report.hours}>
                <XAxis
                  dataKey="hour"
                  tick={{ fill: '#9faea4', fontSize: 11 }}
                />
                <YAxis tick={{ fill: '#9faea4', fontSize: 11 }} width={45} />
                <Tooltip
                  contentStyle={{
                    background: '#17221b',
                    border: '1px solid #3a4b3e',
                  }}
                />
                <Bar
                  dataKey="count"
                  name="Events"
                  fill="#9fe870"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className="panel">
          <h2>First observed artists</h2>
          <div className="large-number">{number(s.first_observed_artists)}</div>
          <p>
            Artists whose first record in this archive falls within the selected
            period. Earlier listening may be missing.
          </p>
          <div className="divider" />
          <h3>What these numbers mean</h3>
          <p>
            Every retained record is a listening event, including partial and
            zero-duration events. Artist names come from the source’s credited
            artist field. Unknown IDs and missing artwork do not block
            statistics.
          </p>
        </section>
      </div>
      <section className="panel">
        <h2>Weekly favorites</h2>
        <p>
          Most recorded events in each Monday-based week within this selection.
          Boundary weeks may be partial.
        </p>
        <div className="week-grid">
          {report.weekly.map((w) => (
            <article key={w.week} className="week">
              <span>Week of {w.week}</span>
              <h3>{w.title}</h3>
              <p>{w.artist}</p>
              <strong>{number(w.count)} events</strong>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
