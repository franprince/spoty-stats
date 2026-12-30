import { useId } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { number } from '../../api';
import type { EntityOnThisDay } from '../../shared/types';
import { listens } from '../home/format';
import { ActivityDayLink } from '../ui';
import { resolveDetailsOnThisDay } from './on-this-day-model';

const dayName = new Intl.DateTimeFormat('en', {
  month: 'long',
  day: 'numeric',
  timeZone: 'UTC',
});

/**
 * The years an artist or a song was in the top three on today's date, embedded
 * in `/api/entity` from the same top-three rules as Moments' On this day panel
 * (P5a-R5). Older cached payloads without `on_this_day` read any already-cached
 * `['on-this-day', query]` data passively without starting a network fetch.
 */
export function DetailsOnThisDay({
  kind,
  entityKey,
  name,
  query,
  onThisDay,
  onOpenActivityDay,
}: {
  kind: 'artist' | 'track';
  entityKey: string;
  name: string;
  query: string;
  onThisDay?: EntityOnThisDay | null;
  onOpenActivityDay?: (day: string) => void;
}) {
  const headingId = useId();
  const client = useQueryClient();
  const resolved = resolveDetailsOnThisDay({
    kind,
    entityKey,
    query,
    onThisDay,
    client,
  });
  if (!resolved) return null;
  const day = dayName.format(new Date(resolved.dayIso + 'T00:00:00Z'));
  const monthDay = resolved.dayIso.slice(5);
  return (
    <section aria-labelledby={headingId}>
      <h3 id={headingId}>On this day</h3>
      <p>
        On {day} in past years, {name} was in your top three{' '}
        {kind === 'artist' ? 'artists' : 'songs'}:
      </p>
      <ol className="details-day-list">
        {resolved.places.map((place) => {
          const anniversaryDay =
            Number.isInteger(place.year) && place.year >= 0
              ? `${String(place.year).padStart(4, '0')}-${monthDay}`
              : '';
          return (
            <li key={place.year}>
              <div className="details-day-main">
                <span className="details-day-year">{place.year}</span>
                <span>
                  number {number(place.place)} · {listens(place.events)}
                </span>
              </div>
              <ActivityDayLink
                day={anniversaryDay}
                onOpenActivityDay={onOpenActivityDay}
                includeDayInAccessibleName
                className="details-row-link"
              />
            </li>
          );
        })}
      </ol>
    </section>
  );
}
