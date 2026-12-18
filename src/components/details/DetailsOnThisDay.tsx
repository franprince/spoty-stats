import { useId } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { number } from '../../api';
import type { OnThisDay } from '../../shared/on-this-day';
import type { EntityOnThisDay, EntityOnThisDayPlace } from '../../shared/types';
import { listens } from '../home/format';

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
}: {
  kind: 'artist' | 'track';
  entityKey: string;
  name: string;
  query: string;
  onThisDay?: EntityOnThisDay | null;
}) {
  const headingId = useId();
  const client = useQueryClient();
  let dayIso: string;
  let places: EntityOnThisDayPlace[];
  if (onThisDay === null) {
    return null;
  } else if (onThisDay !== undefined) {
    dayIso = onThisDay.day;
    places = onThisDay.places;
  } else {
    const cached = client.getQueryData<OnThisDay>(['on-this-day', query]);
    if (
      !cached ||
      !Array.isArray(cached.years) ||
      typeof cached.day !== 'string'
    )
      return null;
    dayIso = cached.day;
    places = cached.years.flatMap((year) => {
      const list = kind === 'artist' ? year.artists : year.songs;
      const entry = list.find((other) => other.key === entityKey);
      // Ties share a place, as the chart's places do.
      const place =
        entry && 1 + list.filter((other) => other.events > entry.events).length;
      return entry && place ? [{ year: year.year, place, ...entry }] : [];
    });
  }
  if (!places.length) return null;
  const day = dayName.format(new Date(dayIso + 'T00:00:00Z'));
  return (
    <section className="details-day" aria-labelledby={headingId}>
      <h3 id={headingId}>On this day</h3>
      <p>
        On {day} in past years, {name} was in your top three{' '}
        {kind === 'artist' ? 'artists' : 'songs'}:
      </p>
      <ol className="details-day-list">
        {places.map((place) => (
          <li key={place.year}>
            <span className="details-day-year">{place.year}</span>
            <span>
              number {number(place.place)} · {listens(place.events)}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
