import { identityColor } from '../motion/identityColor';
import { useState } from 'react';
import type { ListeningPatterns } from '../../shared/insights';
import { number } from '../../api';
import type { ArtistName } from './types';
import { entityKey, fixed, hourLabel } from './format';
import { Field, Select } from '../ui';

import { clockScale } from '../motion/clockScale';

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
  const maxShare = clock ? clockScale(clocks, clock.entity.content_type) : 1;
  const [hour, setHour] = useState(0);
  const target = [
    ...(clock?.hours ?? Array(24).fill(0)).map(
      (n) => n / Math.max(1, clock?.count ?? 1),
    ),
    ...(clock?.baseline_hours ?? Array(24).fill(0)).map(
      (n) => n / Math.max(1, clock?.baseline_count ?? 1),
    ),
  ];
  const shape = target;
  const polygon = (shares: number[]) =>
    shares.map((n, i) => point(i, (n / maxShare) * 108).join(',')).join(' ');

  return (
    <section className="ui-panel pattern-panel">
      <span className="ui-kicker is-row">01 / CIRCADIAN SOUNDTRACK</span>
      <h2>Every artist has a body clock</h2>
      <p>
        Some artists live after midnight. Others belong to your afternoon.
        Compare their hourly share with your usual rhythm.
      </p>
      {clock ? (
        <>
          <Field label="Explore an artist" className="pattern-select">
            <Select
              value={entityKey(clock.entity)}
              onChange={(e) => setArtistKey(e.target.value)}
            >
              {clocks.map((c) => (
                <option key={entityKey(c.entity)} value={entityKey(c.entity)}>
                  {c.entity.name} · {c.entity.content_type}
                </option>
              ))}
            </Select>
          </Field>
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
              points={polygon(shape.slice(24))}
              className="clock-baseline"
            />
            <polygon
              points={polygon(shape.slice(0, 24))}
              className="clock-artist"
              style={{
                fill: identityColor(clock.entity.key),
                fillOpacity: 0.22,
                stroke: identityColor(clock.entity.key),
              }}
            />
            {clock.hours.map((n, h) => {
              const [cx, cy] = point(h, (shape[h] / maxShare) * 108);
              return (
                <circle
                  key={h}
                  cx={cx}
                  cy={cy}
                  r="2.5"
                  className="clock-dot"
                  style={{ fill: identityColor(clock.entity.key) }}
                >
                  <title>
                    {hourLabel(h)}: {n} events, {fixed((n / clock.count) * 100)}
                    %
                  </title>
                </circle>
              );
            })}
            <line
              x1="160"
              y1="150"
              x2={point(hour, 112)[0]}
              y2={point(hour, 112)[1]}
              stroke="currentColor"
              strokeWidth="2"
            />
          </svg>
          <label className="pattern-select">
            Select hour
            <input
              type="range"
              min={0}
              max={23}
              value={hour}
              aria-valuetext={`${hourLabel(hour)}: ${number(clock.hours[hour])} events (${fixed((clock.hours[hour] / clock.count) * 100)}%)`}
              onChange={(event) => setHour(Number(event.target.value))}
            />
          </label>
          <p aria-live="polite" aria-atomic="true">
            {clock.entity.name} · {hourLabel(hour)}: {number(clock.hours[hour])}{' '}
            events ({fixed((clock.hours[hour] / clock.count) * 100)}%); usual
            share{' '}
            {fixed((clock.baseline_hours[hour] / clock.baseline_count) * 100)}
            %.
          </p>
          <div className="pattern-legend">
            <span>
              <i style={{ background: identityColor(clock.entity.key) }} />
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
            <div className="ui-table-scroll is-stacked">
              <table className="ui-table-stacked ui-table-stacked-list is-stacked">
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
                      <td data-label="Hour">{hourLabel(h)}</td>
                      <td data-label="Artist events">{number(n)}</td>
                      <td data-label="Artist share">
                        {fixed((n / clock.count) * 100)}%
                      </td>
                      <td data-label="Usual share">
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
        includes this artist. Equal peaks use the earliest hour. The scale is
        shared across eligible artists of this content type. The chart shows
        aggregate hours, not one actual day.
      </p>
    </section>
  );
}
