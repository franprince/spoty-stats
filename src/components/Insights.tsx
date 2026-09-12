import { useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { ArrowLeftRight, Moon, Sparkles } from 'lucide-react';
import type { Report, CatalogKind } from '../shared/types';
import type { InsightEntity } from '../shared/insights';
import { number } from '../api';
import { EntityDetails } from './EntityDetails';
import { PatternLab } from './PatternLab';
import { SoundtrackStudio } from './SoundtrackStudio';

const weekdays = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];
const percent = (n: number, total: number) =>
  total ? `${((n / total) * 100).toFixed(1)}%` : 'Unknown';
const decimal = (n: number) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(n);

function Metric({
  label,
  value,
  children,
}: {
  label: string;
  value: string;
  children: ReactNode;
}) {
  return (
    <article className="metric">
      <span>{label}</span>
      <strong>{value}</strong>
      <p>{children}</p>
    </article>
  );
}

export function Insights({ report, query }: { report: Report; query: string }) {
  const { insights: data } = report;
  const [selectedCell, setSelectedCell] = useState<number | null>(null);
  const [selectedYear, setSelectedYear] = useState('');
  const [selected, setSelected] = useState<{
    entity: InsightEntity;
    kind: CatalogKind;
  } | null>(null);
  const totals = data.totals;
  const maxCell = Math.max(1, ...data.heatmap.map((cell) => cell.count));
  const peakIndex = data.heatmap.reduce(
    (peak, cell, index, cells) =>
      cell.count > cells[peak].count ? index : peak,
    0,
  );
  const cell = data.heatmap[selectedCell ?? peakIndex];
  const years = [
    ...new Set(data.months.map((month) => month.month.slice(0, 4))),
  ].reverse();
  const year = years.includes(selectedYear) ? selectedYear : years[0] || '';
  const months = data.months.filter((month) => month.month.startsWith(year));
  const maxMonth = Math.max(1, ...months.map((month) => month.count));
  const detailQuery = new URLSearchParams(query);
  if (selected) detailQuery.set('content', selected.entity.content_type);
  const name = (entity: InsightEntity, kind: CatalogKind = 'artist') => (
    <button
      className="name-button"
      onClick={() => setSelected({ entity, kind })}
    >
      {entity.name}
    </button>
  );
  const localTime = (value: string) =>
    new Intl.DateTimeFormat(undefined, {
      timeZone: report.filters.timezone,
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(value));

  return (
    <>
      <section className="panel insights-intro">
        <div>
          <span className="eyebrow">MORE THAN YOUR TOP TEN</span>
          <h2>The patterns behind your plays</h2>
          <p>
            The familiar loops, unexpected returns, and artists that travel
            together. Explore the connections in {number(totals.events)}{' '}
            recorded events.
          </p>
        </div>
        <Sparkles size={38} aria-hidden="true" />
      </section>
      <div className="metric-grid insights-metrics">
        <Metric
          label="On repeat"
          value={percent(totals.repeat_events, totals.events)}
        >
          {number(totals.repeat_events)} events beyond the first of each track
          identity in this selection.
        </Metric>
        <Metric
          label="Your inner circle"
          value={percent(
            totals.top_five_artist_events,
            totals.known_artist_events,
          )}
        >
          Top 5 artists’ share of {number(totals.known_artist_events)} events
          with identified credits.
        </Metric>
        <Metric
          label="One-time encounters"
          value={number(totals.single_play_tracks)}
        >
          Of {number(totals.unique_tracks)} track identities, these appear
          exactly once in this selection.
        </Metric>
        <Metric
          label="First appearances"
          value={number(totals.first_observed_tracks)}
        >
          Track identities whose very first archive event is in this selection.
        </Metric>
        <Metric
          label="A typical recorded event"
          value={
            totals.average_measured_ms === null
              ? 'Unknown'
              : `${decimal(totals.average_measured_ms / 60000)} min`
          }
        >
          Mean actual time across {number(totals.measured_events)} measured
          events, including zeros.
        </Metric>
        <Metric
          label="Your daily pace"
          value={
            totals.events_per_active_day === null
              ? 'Unknown'
              : decimal(totals.events_per_active_day)
          }
        >
          Events per active recorded day. Days without records are excluded.
        </Metric>
        <Metric
          label="After-midnight share"
          value={percent(totals.night_events, totals.events)}
        >
          {number(totals.night_events)} events timestamped from 00:00 through
          05:59 locally.
        </Metric>
        <Metric
          label="Your busiest recorded day"
          value={
            totals.busiest_day ? number(totals.busiest_day.count) : 'Unknown'
          }
        >
          {totals.busiest_day
            ? `Events on ${totals.busiest_day.day}, in your selected timezone.`
            : 'No days in this selection.'}
        </Metric>
      </div>

      <PatternLab data={data.patterns} name={name} />

      <section className="panel">
        <div className="section-heading">
          <div>
            <h2>Your weekly pulse</h2>
            <p>
              Choose an hour to reveal its most frequent artists. Local source
              timestamps · {report.filters.timezone}.
            </p>
          </div>
          <span className="badge">Brighter = more events</span>
        </div>
        <div className="heatmap-scroll">
          <div
            className="listening-heatmap"
            aria-label="Listening events by weekday and hour"
          >
            <span />
            {Array.from({ length: 24 }, (_, hour) => (
              <span className="heatmap-hour" key={hour}>
                {hour % 3 === 0 ? `${String(hour).padStart(2, '0')}` : ''}
              </span>
            ))}
            {weekdays.map((day, weekday) => (
              <div className="heatmap-row" key={day}>
                <span className="heatmap-day">{day.slice(0, 3)}</span>
                {data.heatmap
                  .slice(weekday * 24, weekday * 24 + 24)
                  .map((item) => {
                    const index = weekday * 24 + item.hour;
                    const label = `${day} ${String(item.hour).padStart(2, '0')}:00: ${number(item.count)} events`;
                    return (
                      <button
                        key={item.hour}
                        className="heatmap-cell"
                        aria-label={label}
                        title={label}
                        aria-pressed={(selectedCell ?? peakIndex) === index}
                        style={
                          {
                            '--cell-strength': item.count
                              ? 0.15 + 0.85 * Math.sqrt(item.count / maxCell)
                              : 0,
                          } as CSSProperties
                        }
                        onClick={() => setSelectedCell(index)}
                      />
                    );
                  })}
              </div>
            ))}
          </div>
        </div>
        {cell && (
          <div className="pulse-detail" aria-live="polite">
            <div>
              <span className="eyebrow">
                {selectedCell === null ? 'YOUR PEAK HOUR' : 'SELECTED HOUR'}
              </span>
              <h3>
                {weekdays[cell.weekday]} · {String(cell.hour).padStart(2, '0')}
                :00–{String(cell.hour).padStart(2, '0')}:59
              </h3>
              <p>
                {number(cell.count)} events ·{' '}
                {percent(cell.count, totals.events)} of this selection
              </p>
            </div>
            <div>
              {cell.artists.length ? (
                cell.artists.map((artist) => (
                  <p key={`${artist.entity.content_type}:${artist.entity.key}`}>
                    {name(artist.entity)}{' '}
                    <span className="subtext">
                      {number(artist.count)} events
                    </span>
                  </p>
                ))
              ) : (
                <p>
                  {cell.count
                    ? 'No identified artist credits in this hour.'
                    : 'No recorded events in this hour.'}
                </p>
              )}
            </div>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>A different soundtrack for every hour</h2>
        <p>Top three credited artists in each six-hour slice of your day.</p>
        <div className="week-grid daypart-grid">
          {data.dayparts.map((part, index) => (
            <article className="week" key={part.name}>
              <span>
                {part.hours}{' '}
                {index === 0 && <Moon size={12} aria-hidden="true" />}
              </span>
              <h3>{part.name}</h3>
              <p>
                {number(part.count)} events ·{' '}
                {percent(part.count, totals.events)}
              </p>
              {part.artists.length ? (
                <ol className="daypart-artists">
                  {part.artists.map((artist) => (
                    <li
                      key={`${artist.entity.content_type}:${artist.entity.key}`}
                    >
                      {name(artist.entity)}
                      <span className="subtext">
                        {number(artist.count)} events
                      </span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p>No identified artists in this daypart.</p>
              )}
            </article>
          ))}
        </div>
      </section>

      <section className="panel">
        <div className="section-heading">
          <div>
            <h2>Artists that travel together</h2>
            <p>
              Different artists in consecutive archive events, no more than 30
              minutes apart. Both directions count toward a pairing.
            </p>
          </div>
          <ArrowLeftRight size={24} className="accent" aria-hidden="true" />
        </div>
        {data.connections.length ? (
          <div className="connection-grid">
            {data.connections.map((pair) => (
              <article
                className="connection-card"
                key={JSON.stringify([
                  pair.left.content_type,
                  pair.left.key,
                  pair.right.key,
                ])}
              >
                <div className="connection-names">
                  {name(pair.left)}
                  <ArrowLeftRight size={16} aria-hidden="true" />
                  {name(pair.right)}
                </div>
                <div className="insight-bar" aria-hidden="true">
                  <span
                    style={{
                      width: `${(pair.count / data.connections[0].count) * 100}%`,
                    }}
                  />
                </div>
                <p>
                  <strong>{number(pair.count)} transitions</strong> ·{' '}
                  {number(pair.days)} recorded days
                </p>
                <span className="subtext">
                  {percent(pair.count, data.connected_transitions)} of{' '}
                  {number(data.connected_transitions)} eligible artist
                  transitions
                </span>
              </article>
            ))}
          </div>
        ) : (
          <p className="insight-empty">
            Pairings need consecutive events by different identified artists
            within 30 minutes.
          </p>
        )}
        <p className="muted">
          These are listening-order connections, not musical similarity.
          Filtered-out events break connections. Equal timestamps, mixed content
          types and differing timestamp conventions cannot establish a
          connection. Up to 12 pairings shown.
        </p>
      </section>

      <div className="two-columns">
        <section className="panel">
          <h2>Couldn’t play it just once</h2>
          <p>
            Your longest consecutive runs of the same track identity, with at
            most 30 minutes between ordered timestamps.
          </p>
          {data.repeat_runs.length ? (
            <ol className="insight-list">
              {data.repeat_runs.map((run) => (
                <li key={`${run.entity.key}:${run.start}`}>
                  <div>
                    <h3>{name(run.entity, 'track')}</h3>
                    <p>{run.entity.artist}</p>
                    <span className="subtext">
                      {localTime(run.start)} → {localTime(run.end)}
                    </span>
                  </div>
                  <strong className="insight-value">
                    {run.count}
                    <small>in a row</small>
                  </strong>
                </li>
              ))}
            </ol>
          ) : (
            <p className="insight-empty">
              No consecutive repeat runs in this selection.
            </p>
          )}
        </section>
        <section className="panel">
          <h2>Back after a long time</h2>
          <p>
            Returns after at least 30 elapsed days without another archive event
            for that track. Earlier history is included in the lookback.
          </p>
          {data.rediscoveries.length ? (
            <ol className="insight-list">
              {data.rediscoveries.map((item, index) => (
                <li key={`${item.entity.key}:${item.returned}:${index}`}>
                  <div>
                    <h3>{name(item.entity, 'track')}</h3>
                    <p>{item.entity.artist}</p>
                    <span className="subtext">
                      {item.previous} → {item.returned}
                    </span>
                  </div>
                  <strong className="insight-value">
                    {number(item.gap_days)}
                    <small>days apart</small>
                  </strong>
                </li>
              ))}
            </ol>
          ) : (
            <p className="insight-empty">
              No returns after a gap of 30 days in this selection.
            </p>
          )}
          <p className="muted">
            A gap in records is not proof you stopped listening. Dates use your
            selected timezone; gap lengths use elapsed 24-hour days.
          </p>
        </section>
      </div>

      <section className="panel">
        <div className="section-heading">
          <div>
            <h2>Your changing soundtrack</h2>
            <p>
              Monthly artist leaders and the balance between first appearances
              and familiar returns. Boundary months may be partial.
            </p>
          </div>
          <label className="insight-year">
            Year
            <select
              aria-label="Insights year"
              value={year}
              onChange={(event) => setSelectedYear(event.target.value)}
            >
              {years.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
        </div>
        <SoundtrackStudio
          timezone={report.filters.timezone}
          revision={report.coverage.revision}
        />
        <div className="insight-legend">
          <span>
            <i className="discovery-swatch" />
            First archive appearance
          </span>
          <span>
            <i className="return-swatch" />
            Previously recorded identity
          </span>
        </div>
        <div className="month-list">
          {months.map((month) => (
            <article className="insight-month" key={month.month}>
              <strong>{month.month}</strong>
              <div>
                <div
                  className="month-bar"
                  role="img"
                  aria-label={`${month.month}: ${month.first_observed_tracks} first appearances, ${month.count - month.first_observed_tracks} returning events`}
                  style={{
                    width: `${Math.max(2, (month.count / maxMonth) * 100)}%`,
                  }}
                >
                  <span
                    style={{
                      width: `${(month.first_observed_tracks / month.count) * 100}%`,
                    }}
                  />
                </div>
                <span className="subtext">
                  {number(month.count)} events ·{' '}
                  {number(month.first_observed_tracks)} new track identities ·{' '}
                  {number(month.first_observed_artists)} new artists
                </span>
              </div>
              <div className="month-leader">
                {month.leader ? (
                  <>
                    {name(month.leader.entity)}
                    <span className="subtext">
                      {number(month.leader.count)} events ·{' '}
                      {percent(month.leader.count, month.count)} of the month
                    </span>
                  </>
                ) : (
                  <span className="subtext">Artist unknown</span>
                )}
              </div>
            </article>
          ))}
        </div>
        {!months.length && (
          <p className="insight-empty">No recorded months in this selection.</p>
        )}
        <p className="muted">
          “New” means first in this archive, not first ever heard. A first event
          excluded by your duration filter does not become a new discovery
          later. Months without records are omitted.
        </p>
      </section>

      <section className="panel">
        <h2>How deep you go</h2>
        <p>
          Artists ranked by distinct track identities explored, with at least
          five events. Their signature track shows whether one favorite
          dominates.
        </p>
        {data.artist_depth.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Artist</th>
                  <th>Tracks explored</th>
                  <th>Recorded months</th>
                  <th>Signature track</th>
                </tr>
              </thead>
              <tbody>
                {data.artist_depth.map((artist) => (
                  <tr
                    key={`${artist.entity.content_type}:${artist.entity.key}`}
                  >
                    <td>
                      {name(artist.entity)}
                      <span className="subtext">
                        {number(artist.count)} events
                      </span>
                    </td>
                    <td>
                      <strong>{number(artist.unique_tracks)}</strong>
                    </td>
                    <td>{number(artist.active_months)}</td>
                    <td>
                      {name(artist.top_track, 'track')}
                      <span className="subtext">
                        {percent(artist.top_track_count, artist.count)} of this
                        artist’s events · {number(artist.top_track_count)}{' '}
                        events
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="insight-empty">
            Artist depth needs at least five events for an identified artist.
          </p>
        )}
      </section>
      <details className="panel insights-methods">
        <summary>How to read these patterns</summary>
        <p>
          All patterns use your selected dates, content, duration filter and
          timezone. An event can be partial or zero-duration. Unknown listening
          time is excluded from measured averages, and catalog length is never
          substituted.
        </p>
        <p>
          Artists mean source-credited names (show or book credits for other
          content). Unidentified artists are excluded from artist insights.
          Track identities use the recorded URI, or credited names when no URI
          exists; episodes and chapters follow the same identity rules.
          Different editions can remain separate.
        </p>
        <p>
          Events are grouped by source timestamp. These patterns do not
          reconstruct continuous listening sessions. Runs and pairings require
          both events inside the selection; returns use the complete earlier
          archive. Missing records can affect every pattern. Longest runs and
          returns show up to eight results; artist depth shows up to twelve.
        </p>
      </details>
      {selected && (
        <EntityDetails
          kind={selected.kind}
          item={{
            ...selected.entity,
            count: 0,
            measured_ms: 0,
            measured_events: 0,
            first_observed: '',
          }}
          query={detailQuery.toString()}
          timezone={report.filters.timezone}
          close={() => setSelected(null)}
        />
      )}
    </>
  );
}
