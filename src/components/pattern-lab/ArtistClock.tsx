import { useState } from 'react';
import type { ListeningPatterns } from '../../shared/insights';
import { number } from '../../api';
import type { ArtistName } from './types';
import { entityKey, fixed, hourLabel } from './format';
const point = (hour: number, radius: number) => {
  const angle = (hour / 24) * Math.PI * 2 - Math.PI / 2;
  return [160 + Math.cos(angle) * radius, 150 + Math.sin(angle) * radius];
};

export function ArtistClock({
  clocks,
  name,
}: {
  clocks: ListeningPatterns['clocks'];
  name: ArtistName;
}) {
  const [artistKey, setArtistKey] = useState('');
  const clock =
    clocks.find((c) => entityKey(c.entity) === artistKey) ?? clocks[0];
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
              {clocks.map((c) => (
                <option key={entityKey(c.entity)} value={entityKey(c.entity)}>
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
                <circle key={h} cx={cx} cy={cy} r="2.5" className="clock-dot">
                  <title>
                    {hourLabel(h)}: {n} events, {fixed((n / clock.count) * 100)}
                    %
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
              {hourLabel(clock.peak_hour)} <span>is their busiest hour</span>
            </strong>
            <p>
              {name(clock.entity)}: {number(clock.hours[clock.peak_hour])} of{' '}
              {number(clock.count)} events (
              {fixed((clock.hours[clock.peak_hour] / clock.count) * 100)}%).
              That hour holds{' '}
              {fixed(
                (clock.baseline_hours[clock.peak_hour] / clock.baseline_count) *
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
        Up to 12 most recorded eligible artists. Hourly shares use local source
        timestamps and identified credits of the same content type. The baseline
        includes this artist. Equal peaks use the earliest hour.
      </p>
    </section>
  );
}
