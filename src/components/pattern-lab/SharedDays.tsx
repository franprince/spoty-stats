import { useState } from 'react';
import type { ListeningPatterns } from '../../shared/insights';
import { number } from '../../api';
import type { ArtistName } from './types';
import { entityKey, fixed } from './format';

export function SharedDays({
  shared_days,
  name,
}: {
  shared_days: ListeningPatterns['shared_days'];
  name: ArtistName;
}) {
  const [pairKey, setPairKey] = useState('');
  const pairId = (p: ListeningPatterns['shared_days'][number]) =>
    JSON.stringify([entityKey(p.left), entityKey(p.right)]);
  const pair = shared_days.find((p) => pairId(p) === pairKey) ?? shared_days[0];

  return (
    <section className="panel pattern-panel">
      <span className="eyebrow">02 / SHARED-DAY ATTRACTION</span>
      <h2>They keep finding each other</h2>
      <p>
        Artists that turn up on the same days more often than their individual
        day counts would suggest.
      </p>
      {pair ? (
        <>
          <label className="pattern-select">
            Explore a pairing
            <select
              value={pairId(pair)}
              onChange={(e) => setPairKey(e.target.value)}
            >
              {shared_days.map((p) => (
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
              Across {number(pair.total_days)} active {pair.left.content_type}{' '}
              days. Baseline overlap = {number(pair.left_days)} ×{' '}
              {number(pair.right_days)} ÷ {number(pair.total_days)}. A{' '}
              {fixed(pair.lift)}× ratio describes day overlap, not statistical
              significance.
            </p>
          </div>
        </>
      ) : (
        <p className="insight-empty">
          No above-baseline pairings yet. Each artist needs five active days,
          with at least three shared days.
        </p>
      )}
      <p className="pattern-method">
        Top 12 ratios among the 40 most recorded eligible artists per content
        type. Each day counts once per artist; all selected active days of that
        type form the baseline. Shared eras or routines can explain overlap.
      </p>
    </section>
  );
}
