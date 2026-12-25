import { useState } from 'react';
import type { ListeningPatterns } from '../../shared/insights';
import { number } from '../../api';
import type { ArtistName } from './types';
import { entityKey, fixed } from './format';
import { Field, Select } from '../ui';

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
  const leftOnly = pair ? Math.max(0, pair.left_days - pair.shared_days) : 0;
  const rightOnly = pair ? Math.max(0, pair.right_days - pair.shared_days) : 0;
  const unionDays = pair ? leftOnly + pair.shared_days + rightOnly : 0;

  return (
    <section className="ui-panel pattern-panel">
      <span className="ui-kicker is-row">02 / SHARED-DAY ATTRACTION</span>
      <h2>They keep finding each other</h2>
      <p>
        Artists that turn up on the same days more often than their individual
        day counts would suggest.
      </p>
      {pair ? (
        <>
          <Field label="Explore a pairing" className="pattern-select">
            <Select
              value={pairId(pair)}
              onChange={(e) => setPairKey(e.target.value)}
            >
              {shared_days.map((p) => (
                <option key={pairId(p)} value={pairId(p)}>
                  {p.left.name} + {p.right.name} · {p.left.content_type}
                </option>
              ))}
            </Select>
          </Field>
          <div className="shared-days-story">
            <div className="shared-days-artists">
              <div className="shared-days-artist">
                <span
                  className="shared-days-artist-marker"
                  aria-hidden="true"
                />
                <div>
                  {name(pair.left)}
                  <span>{number(pair.left_days)} active days</span>
                </div>
              </div>
              <span className="shared-days-plus" aria-hidden="true">
                +
              </span>
              <div className="shared-days-artist secondary">
                <span
                  className="shared-days-artist-marker"
                  aria-hidden="true"
                />
                <div>
                  {name(pair.right)}
                  <span>{number(pair.right_days)} active days</span>
                </div>
              </div>
            </div>
            <div className="shared-days-result">
              <div>
                <span className="shared-days-kicker">THE DAYS THEY SHARE</span>
                <strong>{number(pair.shared_days)}</strong>
                <span>shared active days</span>
              </div>
              <div className="shared-days-lift">
                <strong>{fixed(pair.lift)}×</strong>
                <span>the expected overlap</span>
              </div>
            </div>
            <div className="shared-days-meter-label">
              <span>DAYS WITH EITHER ARTIST</span>
              <strong>{number(unionDays)} days</strong>
            </div>
            <div
              className="shared-days-meter"
              role="img"
              aria-label={`${pair.left.name} and ${pair.right.name}: ${pair.shared_days} shared days, ${fixed(pair.expected_days)} expected, ${fixed(pair.lift)} times baseline.`}
            >
              <span
                className="shared-days-only-left"
                style={{ width: `${(leftOnly / unionDays) * 100}%` }}
              />
              <span
                className="shared-days-together"
                style={{ width: `${(pair.shared_days / unionDays) * 100}%` }}
              />
              <span
                className="shared-days-only-right"
                style={{ width: `${(rightOnly / unionDays) * 100}%` }}
              />
            </div>
            <div className="shared-days-legend">
              <span>
                <i className="shared-days-only-left" /> {number(leftOnly)} only{' '}
                {pair.left.name}
              </span>
              <span>
                <i className="shared-days-together" />{' '}
                {number(pair.shared_days)} together
              </span>
              <span>
                <i className="shared-days-only-right" /> {number(rightOnly)}{' '}
                only {pair.right.name}
              </span>
            </div>
            <p className="shared-days-baseline">
              {fixed(pair.expected_days)} days expected across{' '}
              {number(pair.total_days)} active {pair.left.content_type} days.
              Baseline = {number(pair.left_days)} × {number(pair.right_days)} ÷{' '}
              {number(pair.total_days)}. This ratio describes day overlap, not
              statistical significance.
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
