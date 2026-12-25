import { useState } from 'react';
import type { ListeningPatterns } from '../../shared/insights';
import { number } from '../../api';
import type { ArtistName } from './types';
import { entityKey } from './format';
import { Field, Select } from '../ui';

export function Boomerangs({
  boomerangs,
  name,
}: {
  boomerangs: ListeningPatterns['boomerangs'];
  name: ArtistName;
}) {
  const [loopKey, setLoopKey] = useState('');
  const loopId = (l: ListeningPatterns['boomerangs'][number]) =>
    JSON.stringify([entityKey(l.home), entityKey(l.away)]);
  const loop = boomerangs.find((l) => loopId(l) === loopKey) ?? boomerangs[0];

  return (
    <section className="ui-panel pattern-panel">
      <span className="ui-kicker is-row">04 / THE BOOMERANG EFFECT</span>
      <h2>You always come right back</h2>
      <p>
        An artist, a brief detour, then the same artist again. Your most
        frequent A → B → A patterns in three consecutive events.
      </p>
      {loop ? (
        <>
          <Field label="Explore a boomerang" className="pattern-select">
            <Select
              value={loopId(loop)}
              onChange={(e) => setLoopKey(e.target.value)}
            >
              {boomerangs.map((l) => (
                <option key={loopId(l)} value={loopId(l)}>
                  {l.home.name} → {l.away.name} → {l.home.name} ·{' '}
                  {l.home.content_type}
                </option>
              ))}
            </Select>
          </Field>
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
          <p>
            Aggregate A → B → A pattern across {number(loop.days)} recorded
            return days. Arrows show the aggregate pattern, rather than an
            individual event.
          </p>
          <div className="attraction-names">
            <div>
              <span className="ui-table-subtext">A / Home base</span>
              {name(loop.home)}
            </div>
            <div>
              <span className="ui-table-subtext">B / The detour</span>
              {name(loop.away)}
            </div>
          </div>
          <div className="pattern-evidence">
            <strong>
              {number(loop.count)} boomerangs{' '}
              <span>across {number(loop.days)} return days</span>
            </strong>
            <p>
              Each hop is at most 30 minutes apart. Overlapping triples count: A
              → B → A → B contains one boomerang in each direction.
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
        content, differing timestamp conventions and gaps break the chain. These
        are source-timestamp sequences, not reconstructed sessions.
      </p>
    </section>
  );
}
