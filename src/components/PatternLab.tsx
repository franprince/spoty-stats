import { useState } from 'react';
import type { ReactNode } from 'react';
import type { InsightEntity, ListeningPatterns } from '../shared/insights';
import { number } from '../api';
import './patterns.css';

const fixed = (value: number) => value.toFixed(1);
const hourLabel = (hour: number) => `${String(hour).padStart(2, '0')}:00`;
const entityKey = (entity: InsightEntity) =>
  `${entity.content_type}:${entity.key}`;
const point = (hour: number, radius: number) => {
  const angle = (hour / 24) * Math.PI * 2 - Math.PI / 2;
  return [160 + Math.cos(angle) * radius, 150 + Math.sin(angle) * radius];
};

export function PatternLab({
  data,
  name,
}: {
  data: ListeningPatterns;
  name: (entity: InsightEntity) => ReactNode;
}) {
  const [artistKey, setArtistKey] = useState('');
  const [pairKey, setPairKey] = useState('');
  const [shiftKey, setShiftKey] = useState('');
  const [selectedYear, setSelectedYear] = useState('');
  const [selectedType, setSelectedType] = useState('');
  const [loopKey, setLoopKey] = useState('');
  const clock =
    data.clocks.find((c) => entityKey(c.entity) === artistKey) ??
    data.clocks[0];
  const pairId = (p: ListeningPatterns['shared_days'][number]) =>
    JSON.stringify([entityKey(p.left), entityKey(p.right)]);
  const pair =
    data.shared_days.find((p) => pairId(p) === pairKey) ?? data.shared_days[0];
  const types = [...new Set(data.taste_shifts.map((s) => s.content_type))];
  const type = types.includes(selectedType as (typeof types)[number])
    ? selectedType
    : types[0];
  const years = [
    ...new Set(
      data.taste_shifts
        .filter((s) => s.content_type === type)
        .map((s) => s.to.slice(0, 4)),
    ),
  ].reverse();
  const year = years.includes(selectedYear) ? selectedYear : years[0];
  const shifts = data.taste_shifts.filter(
    (s) => s.content_type === type && s.to.startsWith(year),
  );
  const shift =
    shifts.find((s) => s.to === shiftKey) ??
    [...shifts].sort((a, b) => b.distance - a.distance)[0];
  const loopId = (l: ListeningPatterns['boomerangs'][number]) =>
    JSON.stringify([entityKey(l.home), entityKey(l.away)]);
  const loop =
    data.boomerangs.find((l) => loopId(l) === loopKey) ?? data.boomerangs[0];
  const maxShare = clock
    ? Math.max(
        ...clock.hours.map((n) => n / clock.count),
        ...clock.baseline_hours.map((n) => n / clock.baseline_count),
      )
    : 1;
  const polygon = (hours: number[], count: number) =>
    hours
      .map((n, i) => point(i, (n / count / maxShare) * 108).join(','))
      .join(' ');

  return (
    <div className="pattern-lab">
      <div className="pattern-heading">
        <span className="eyebrow">THE CURIOSITY CABINET</span>
        <h2>A little stranger. A little more you.</h2>
        <p>
          Explore the tiny rituals and unexpected relationships hiding in your
          archive.
        </p>
      </div>
      <div className="pattern-grid">
        <section className="panel pattern-panel">
          <span className="eyebrow">01 / CIRCADIAN SOUNDTRACK</span>
          <h2>Every artist has a body clock</h2>
          <p>
            Some artists live after midnight. Others belong to your afternoon.
            Compare their hourly share with your usual rhythm.
          </p>
          {clock ? (
            <>
              <label className="pattern-select">
                Explore an artist
                <select
                  value={entityKey(clock.entity)}
                  onChange={(e) => setArtistKey(e.target.value)}
                >
                  {data.clocks.map((c) => (
                    <option
                      key={entityKey(c.entity)}
                      value={entityKey(c.entity)}
                    >
                      {c.entity.name} · {c.entity.content_type}
                    </option>
                  ))}
                </select>
              </label>
              <svg
                className="clock-graphic"
                viewBox="0 0 320 300"
                role="img"
                aria-label={`${clock.entity.name} hourly listening clock. Peak ${hourLabel(clock.peak_hour)}, ${fixed(clock.peak_lift)} times baseline share.`}
              >
                {[36, 72, 108].map((r) => (
                  <circle
                    key={r}
                    cx="160"
                    cy="150"
                    r={r}
                    className="pattern-guide"
                  />
                ))}
                {[0, 6, 12, 18].map((h) => {
                  const [x, y] = point(h, 108);
                  const [tx, ty] = point(h, 132);
                  return (
                    <g key={h}>
                      <line
                        x1="160"
                        y1="150"
                        x2={x}
                        y2={y}
                        className="pattern-guide"
                      />
                      <text x={tx} y={ty + 4} textAnchor="middle">
                        {hourLabel(h)}
                      </text>
                    </g>
                  );
                })}
                <polygon
                  points={polygon(clock.baseline_hours, clock.baseline_count)}
                  className="clock-baseline"
                />
                <polygon
                  points={polygon(clock.hours, clock.count)}
                  className="clock-artist"
                />
                {clock.hours.map((n, h) => {
                  const [cx, cy] = point(h, (n / clock.count / maxShare) * 108);
                  return (
                    <circle
                      key={h}
                      cx={cx}
                      cy={cy}
                      r="2.5"
                      className="clock-dot"
                    >
                      <title>
                        {hourLabel(h)}: {n} events,{' '}
                        {fixed((n / clock.count) * 100)}%
                      </title>
                    </circle>
                  );
                })}
              </svg>
              <div className="pattern-legend">
                <span>
                  <i className="artist-key" />
                  Artist
                </span>
                <span>
                  <i className="baseline-key" />
                  Usual rhythm
                </span>
                <span>Outer ring: {fixed(maxShare * 100)}%</span>
              </div>
              <div className="pattern-evidence">
                <strong>
                  {hourLabel(clock.peak_hour)}{' '}
                  <span>is their busiest hour</span>
                </strong>
                <p>
                  {name(clock.entity)}: {number(clock.hours[clock.peak_hour])}{' '}
                  of {number(clock.count)} events (
                  {fixed((clock.hours[clock.peak_hour] / clock.count) * 100)}%).
                  That hour holds{' '}
                  {fixed(
                    (clock.baseline_hours[clock.peak_hour] /
                      clock.baseline_count) *
                      100,
                  )}
                  % of {number(clock.baseline_count)} identified{' '}
                  {clock.entity.content_type} events:{' '}
                  <b>{fixed(clock.peak_lift)}×</b> the baseline share.
                </p>
              </div>
              <details className="pattern-data">
                <summary>See all 24 hours</summary>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Hour</th>
                        <th>Artist events</th>
                        <th>Artist share</th>
                        <th>Usual share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {clock.hours.map((n, h) => (
                        <tr key={h}>
                          <td>{hourLabel(h)}</td>
                          <td>{number(n)}</td>
                          <td>{fixed((n / clock.count) * 100)}%</td>
                          <td>
                            {fixed(
                              (clock.baseline_hours[h] / clock.baseline_count) *
                                100,
                            )}
                            %
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          ) : (
            <p className="insight-empty">
              An artist needs at least 10 events to reveal a body clock.
            </p>
          )}
          <p className="pattern-method">
            Up to 12 most recorded eligible artists. Hourly shares use local
            source timestamps and identified credits of the same content type.
            The baseline includes this artist. Equal peaks use the earliest
            hour.
          </p>
        </section>

        <section className="panel pattern-panel">
          <span className="eyebrow">02 / SHARED-DAY ATTRACTION</span>
          <h2>They keep finding each other</h2>
          <p>
            Artists that turn up on the same days more often than their
            individual day counts would suggest.
          </p>
          {pair ? (
            <>
              <label className="pattern-select">
                Explore a pairing
                <select
                  value={pairId(pair)}
                  onChange={(e) => setPairKey(e.target.value)}
                >
                  {data.shared_days.map((p) => (
                    <option key={pairId(p)} value={pairId(p)}>
                      {p.left.name} + {p.right.name} · {p.left.content_type}
                    </option>
                  ))}
                </select>
              </label>
              <svg
                className="attraction-graphic"
                viewBox="0 0 420 245"
                role="img"
                aria-label={`${pair.left.name} and ${pair.right.name}: ${pair.shared_days} shared days, ${fixed(pair.expected_days)} expected, ${fixed(pair.lift)} times baseline.`}
              >
                <path
                  d="M 80 125 C 130 10, 290 10, 340 125"
                  className="attraction-orbit"
                />
                <path
                  d="M 80 125 C 130 235, 290 235, 340 125"
                  className="attraction-orbit secondary"
                />
                <line
                  x1="80"
                  y1="125"
                  x2="340"
                  y2="125"
                  className="pattern-guide"
                />
                <circle cx="80" cy="125" r="39" className="attraction-node" />
                <circle
                  cx="340"
                  cy="125"
                  r="39"
                  className="attraction-node secondary"
                />
                <text
                  x="80"
                  y="125"
                  className="pattern-svg-value"
                  textAnchor="middle"
                >
                  {number(pair.left_days)}
                </text>
                <text x="80" y="142" textAnchor="middle">
                  days
                </text>
                <text
                  x="340"
                  y="125"
                  className="pattern-svg-value"
                  textAnchor="middle"
                >
                  {number(pair.right_days)}
                </text>
                <text x="340" y="142" textAnchor="middle">
                  days
                </text>
                <rect
                  x="161"
                  y="101"
                  width="98"
                  height="48"
                  rx="24"
                  className="attraction-center"
                />
                <text
                  x="210"
                  y="132"
                  className="pattern-svg-value"
                  textAnchor="middle"
                >
                  {fixed(pair.lift)}×
                </text>
                <text x="210" y="211" textAnchor="middle">
                  {number(pair.shared_days)} days in each other’s orbit
                </text>
              </svg>
              <div className="attraction-names">
                <div>
                  {name(pair.left)}
                  <span className="subtext">
                    {number(pair.left_days)} active days
                  </span>
                </div>
                <div>
                  {name(pair.right)}
                  <span className="subtext">
                    {number(pair.right_days)} active days
                  </span>
                </div>
              </div>
              <div className="pattern-evidence">
                <strong>
                  {number(pair.shared_days)} shared days{' '}
                  <span>vs. {fixed(pair.expected_days)} expected</span>
                </strong>
                <p>
                  Across {number(pair.total_days)} active{' '}
                  {pair.left.content_type} days. Baseline overlap ={' '}
                  {number(pair.left_days)} × {number(pair.right_days)} ÷{' '}
                  {number(pair.total_days)}. A {fixed(pair.lift)}× ratio
                  describes day overlap, not statistical significance.
                </p>
              </div>
            </>
          ) : (
            <p className="insight-empty">
              No above-baseline pairings yet. Each artist needs five active
              days, with at least three shared days.
            </p>
          )}
          <p className="pattern-method">
            Top 12 ratios among the 40 most recorded eligible artists per
            content type. Each day counts once per artist; all selected active
            days of that type form the baseline. Shared eras or routines can
            explain overlap.
          </p>
        </section>

        <section className="panel pattern-panel">
          <span className="eyebrow">03 / TASTE TECTONICS</span>
          <h2>When your musical world moves</h2>
          <p>
            How much your artist mix changes from one calendar month to the
            next. Same proportions: 0%. Entirely different artists: 100%.
          </p>
          {shift ? (
            <>
              <div className="pattern-controls">
                <label>
                  Content
                  <select
                    aria-label="Taste shift content"
                    value={type}
                    onChange={(e) => setSelectedType(e.target.value)}
                  >
                    {types.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Year
                  <select
                    aria-label="Taste shift year"
                    value={year}
                    onChange={(e) => setSelectedYear(e.target.value)}
                  >
                    {years.map((y) => (
                      <option key={y}>{y}</option>
                    ))}
                  </select>
                </label>
              </div>
              <div
                className="shift-chart"
                role="group"
                aria-label="Monthly taste shifts, fixed scale from 0 to 100 percent"
              >
                {Array.from({ length: 12 }, (_, i) => {
                  const month = `${year}-${String(i + 1).padStart(2, '0')}`;
                  const item = shifts.find((s) => s.to === month);
                  return item ? (
                    <button
                      key={month}
                      className="shift-column"
                      aria-label={`${month}: ${fixed(item.distance)}% taste shift`}
                      aria-pressed={shift.to === month}
                      onClick={() => setShiftKey(month)}
                    >
                      <span className="shift-track">
                        <span style={{ height: `${item.distance}%` }} />
                      </span>
                      <span>{month.slice(5)}</span>
                    </button>
                  ) : (
                    <div
                      key={month}
                      className="shift-column shift-missing"
                      aria-label={`${month}: insufficient consecutive-month evidence`}
                    >
                      <span className="shift-track">·</span>
                      <span>{month.slice(5)}</span>
                    </div>
                  );
                })}
              </div>
              <div className="pattern-legend">
                <span>Bar height: 0–100% shift</span>
                <span>· = insufficient evidence</span>
              </div>
              <div className="pattern-evidence" aria-live="polite">
                <strong>
                  {fixed(shift.distance)}% <span>artist-mix shift</span>
                </strong>
                <p>
                  {shift.from} → {shift.to} · {number(shift.previous_events)} →{' '}
                  {number(shift.current_events)} identified {shift.content_type}{' '}
                  events.
                </p>
                <div className="shift-movers">
                  {shift.rising && (
                    <p>
                      <span className="subtext">Biggest rise</span>
                      {name(shift.rising.entity)}{' '}
                      <b>+{fixed(shift.rising.change)} pp</b>
                    </p>
                  )}
                  {shift.fading && (
                    <p>
                      <span className="subtext">Biggest fall</span>
                      {name(shift.fading.entity)}{' '}
                      <b>{fixed(shift.fading.change)} pp</b>
                    </p>
                  )}
                </div>
                {!shift.rising && (
                  <p>
                    The artist proportions are identical in these two months.
                  </p>
                )}
              </div>
            </>
          ) : (
            <p className="insight-empty">
              Taste shifts need two consecutive calendar months with at least 20
              identified events each, within the same content type.
            </p>
          )}
          <p className="pattern-method">
            Half the sum of absolute changes in all artist event shares (total
            variation distance). “pp” means percentage points. Missing months
            break comparisons; selected boundary months can be partial. This
            measures recorded artist mix, not genres or mood.
          </p>
        </section>

        <section className="panel pattern-panel">
          <span className="eyebrow">04 / THE BOOMERANG EFFECT</span>
          <h2>You always come right back</h2>
          <p>
            An artist, a brief detour, then the same artist again. Your most
            frequent A → B → A patterns in three consecutive events.
          </p>
          {loop ? (
            <>
              <label className="pattern-select">
                Explore a boomerang
                <select
                  value={loopId(loop)}
                  onChange={(e) => setLoopKey(e.target.value)}
                >
                  {data.boomerangs.map((l) => (
                    <option key={loopId(l)} value={loopId(l)}>
                      {l.home.name} → {l.away.name} → {l.home.name} ·{' '}
                      {l.home.content_type}
                    </option>
                  ))}
                </select>
              </label>
              <svg
                className="boomerang-graphic"
                viewBox="0 0 420 245"
                role="img"
                aria-label={`${loop.home.name} to ${loop.away.name} and back: ${loop.count} boomerangs across ${loop.days} return days.`}
              >
                <path
                  d="M 95 94 C 140 24, 280 24, 325 94"
                  className="boomerang-path"
                />
                <path d="m 311 88 15 8 1 -17" className="boomerang-path" />
                <path
                  d="M 325 155 C 280 226, 140 226, 95 155"
                  className="boomerang-path secondary"
                />
                <path
                  d="m 109 162 -15 -8 -1 17"
                  className="boomerang-path secondary"
                />
                <circle cx="80" cy="125" r="37" className="attraction-node" />
                <circle
                  cx="340"
                  cy="125"
                  r="37"
                  className="attraction-node secondary"
                />
                <text
                  x="80"
                  y="133"
                  className="pattern-svg-value"
                  textAnchor="middle"
                >
                  A
                </text>
                <text
                  x="340"
                  y="133"
                  className="pattern-svg-value"
                  textAnchor="middle"
                >
                  B
                </text>
                <text
                  x="210"
                  y="126"
                  className="pattern-svg-value"
                  textAnchor="middle"
                >
                  {number(loop.count)}
                </text>
                <text x="210" y="145" textAnchor="middle">
                  round trips
                </text>
              </svg>
              <div className="attraction-names">
                <div>
                  <span className="subtext">A / Home base</span>
                  {name(loop.home)}
                </div>
                <div>
                  <span className="subtext">B / The detour</span>
                  {name(loop.away)}
                </div>
              </div>
              <div className="pattern-evidence">
                <strong>
                  {number(loop.count)} boomerangs{' '}
                  <span>across {number(loop.days)} return days</span>
                </strong>
                <p>
                  Each hop is at most 30 minutes apart. Overlapping triples
                  count: A → B → A → B contains one boomerang in each direction.
                </p>
              </div>
            </>
          ) : (
            <p className="insight-empty">
              No boomerangs in this selection. Look for three consecutive events
              with an A → B → A artist pattern.
            </p>
          )}
          <p className="pattern-method">
            Up to eight patterns. Excluded events, tied timestamp groups, mixed
            content, differing timestamp conventions and gaps break the chain.
            These are source-timestamp sequences, not reconstructed sessions.
          </p>
        </section>
      </div>
    </div>
  );
}
