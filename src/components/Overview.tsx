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
import {
  ArrowUpRight,
  Clock3,
  Disc3,
  CalendarDays,
  SkipForward,
  Sparkles,
  Music2,
} from 'lucide-react';
import type { Report } from '../shared/types';
import { hours, number } from '../api';
import { Artwork } from './Artwork';

const tooltipStyle = {
  background: 'var(--surface)',
  border: '1px solid var(--line)',
  color: 'var(--text)',
  borderRadius: 14,
  boxShadow: 'var(--shadow)',
  fontSize: 12,
};
export function Overview({
  report,
  navigate,
}: {
  report: Report;
  navigate?: (tab: string) => void;
}) {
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
  const favorite = report.artists[0];
  return (
    <>
      <section className="listening-hero">
        <div className="hero-copy">
          <span className="eyebrow">
            <Music2 size={14} aria-hidden="true" /> THE SOUNDTRACK YOU KEEP
          </span>
          <h2>
            Some things just
            <br />
            sound like <em>you.</em>
          </h2>
          <p>
            {number(s.unique_artists)} credited artists.{' '}
            {number(s.unique_tracks)} track identities.
            <br />
            Every one a little part of your story.
          </p>
          {navigate && (
            <button className="hero-link" onClick={() => navigate('rankings')}>
              Meet your favorites <ArrowUpRight size={16} />
            </button>
          )}
        </div>
        <div className="record-scene" aria-hidden="true">
          <div className="record-sleeve">
            <span>
              THE
              <br />
              PERSONAL
              <br />
              COLLECTION.
            </span>
            <small>VOL. 01 — YOUR LISTENING ARCHIVE</small>
          </div>
          <div className="vinyl">
            <div className="vinyl-label">
              <Music2 size={25} />
              <span>SIDE A</span>
            </div>
          </div>
          <span className="record-spark">✳</span>
        </div>
        {favorite && (
          <div className="hero-favorite">
            <Artwork item={favorite.catalog} name={favorite.name} artist />
            <div>
              <span className="eyebrow">ALWAYS IN ROTATION</span>
              <strong>{favorite.name}</strong>
              <span className="subtext">
                {number(favorite.count)} recorded events in this selection
              </span>
            </div>
          </div>
        )}
      </section>
      <div className="metric-grid overview-metrics">
        <article className="metric">
          <div className="metric-heading">
            <span>Measured listening</span>
            <Clock3 size={18} aria-hidden="true" />
          </div>
          <strong>
            {hours(s.measured_ms)}
            <small> hrs</small>
          </strong>
          <p>{number(s.measured_events)} events with actual duration</p>
        </article>
        <article className="metric">
          <div className="metric-heading">
            <span>Listening events</span>
            <Disc3 size={18} aria-hidden="true" />
          </div>
          <strong>{number(s.events)}</strong>
          <p>{number(s.unique_tracks)} distinct track identities</p>
        </article>
        <article className="metric">
          <div className="metric-heading">
            <span>Active recorded days</span>
            <CalendarDays size={18} aria-hidden="true" />
          </div>
          <strong>{number(s.active_days)}</strong>
          <p>Longest observed streak: {s.longest_observed_streak} days</p>
        </article>
        <article className="metric">
          <div className="metric-heading">
            <span>Reported skip rate</span>
            <SkipForward size={18} aria-hidden="true" />
          </div>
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
      <div className="overview-columns">
        <section className="panel listening-chart-panel">
          <div className="section-heading">
            <div>
              <span className="eyebrow">THE BIG PICTURE</span>
              <h2>Your listening over time</h2>
              <p>
                {monthly ? 'Monthly' : 'Daily'} measured hours · empty periods
                mean no records
              </p>
            </div>
            <span className="chart-legend">
              <i />
              Hours listened
            </span>
          </div>
          <div
            className="chart"
            role="img"
            aria-label="Measured listening hours over the selected period"
          >
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={data}
                margin={{ top: 15, right: 10, bottom: 0, left: 0 }}
              >
                <defs>
                  <linearGradient
                    id="listening-fill"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop
                      offset="0%"
                      stopColor="var(--chart-green)"
                      stopOpacity={0.25}
                    />
                    <stop
                      offset="100%"
                      stopColor="var(--chart-green)"
                      stopOpacity={0.01}
                    />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  stroke="var(--line)"
                  vertical={false}
                  strokeDasharray="4 5"
                />
                <XAxis
                  dataKey="date"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: 'var(--muted)', fontSize: 10 }}
                  minTickGap={45}
                  tickMargin={12}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: 'var(--muted)', fontSize: 10 }}
                  width={42}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  labelStyle={{ color: 'var(--text)' }}
                  itemStyle={{ color: 'var(--accent)' }}
                />
                <Area
                  type="monotone"
                  dataKey="hours"
                  name="Hours"
                  stroke="var(--chart-green)"
                  strokeWidth={2.5}
                  fill="url(#listening-fill)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className="panel rotation-panel">
          <div className="section-heading">
            <div>
              <span className="eyebrow">THE REGULARS</span>
              <h2>In heavy rotation</h2>
            </div>
            <Disc3 size={20} className="accent" aria-hidden="true" />
          </div>
          <p>The artists you keep coming back to.</p>
          <ol className="rotation-list">
            {report.artists.slice(0, 5).map((artist, index) => (
              <li key={artist.key}>
                <span className="rotation-rank">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <Artwork item={artist.catalog} name={artist.name} artist />
                <div>
                  <strong>{artist.name}</strong>
                  <span className="subtext">{number(artist.count)} events</span>
                  <div className="rotation-bar" aria-hidden="true">
                    <span
                      style={{
                        width: `${(artist.count / (favorite?.count || 1)) * 100}%`,
                      }}
                    />
                  </div>
                </div>
              </li>
            ))}
          </ol>
          {navigate && (
            <button
              className="text-button"
              onClick={() => navigate('rankings')}
            >
              See all rankings <ArrowUpRight size={15} />
            </button>
          )}
        </section>
      </div>
      <div className="two-columns">
        <section className="panel">
          <div className="section-heading">
            <div>
              <span className="eyebrow">YOUR DAILY RHYTHM</span>
              <h2>When you listen</h2>
            </div>
            <Clock3 size={20} className="accent" aria-hidden="true" />
          </div>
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
                <CartesianGrid
                  stroke="var(--line)"
                  vertical={false}
                  strokeDasharray="4 5"
                />
                <XAxis
                  dataKey="hour"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: 'var(--muted)', fontSize: 10 }}
                  tickMargin={10}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: 'var(--muted)', fontSize: 10 }}
                  width={42}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  cursor={{ fill: 'var(--hover)' }}
                  labelStyle={{ color: 'var(--text)' }}
                  itemStyle={{ color: 'var(--purple)' }}
                />
                <Bar
                  dataKey="count"
                  name="Events"
                  fill="var(--chart-purple)"
                  radius={[5, 5, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className="panel discovery-panel">
          <span className="discovery-icon">
            <Sparkles size={24} aria-hidden="true" />
          </span>
          <span className="eyebrow">ROOM FOR SOMETHING NEW</span>
          <h2>First observed artists</h2>
          <div className="large-number">{number(s.first_observed_artists)}</div>
          <p>
            Artists whose first record in this archive falls within the selected
            period. Earlier listening may be missing.
          </p>
          {navigate && (
            <button
              className="text-button"
              onClick={() => navigate('insights')}
            >
              Follow your curiosity <ArrowUpRight size={16} />
            </button>
          )}
          <details className="stat-definition">
            <summary>What counts as a listening event?</summary>
            <p>
              Every retained record counts, including partial and zero-duration
              events. Artist names come from source credits. Missing catalog
              data never blocks statistics.
            </p>
          </details>
        </section>
      </div>
      <section className="panel">
        <div className="section-heading">
          <div>
            <span className="eyebrow">LITTLE TIME CAPSULES</span>
            <h2>Weekly favorites</h2>
            <p>
              Most recorded events in each Monday-based week. Boundary weeks may
              be partial.
            </p>
          </div>
          <CalendarDays size={20} className="accent" aria-hidden="true" />
        </div>
        <div className="week-grid">
          {report.weekly.map((w, index) => (
            <article key={w.week} className="week">
              <div className="week-top">
                <span>Week of {w.week}</span>
                <span className="week-number">
                  {String(index + 1).padStart(2, '0')}
                </span>
              </div>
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
