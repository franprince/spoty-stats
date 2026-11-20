import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, number } from '../../api';
import type { OnThisDay } from '../../shared/on-this-day';
import { listens } from '../home/format';

const dayName = new Intl.DateTimeFormat('en', {
  month: 'long',
  day: 'numeric',
  timeZone: 'UTC',
});

/**
 * The years an artist or a song was in the top three on today's date, from
 * Moments' own On this day request (P5a-R5). That request keeps only each
 * year's top three, so this never claims a listen outside them. Nothing
 * shows when it never placed, or when the request fails: it is extra.
 */
export function DetailsOnThisDay({
  kind,
  entityKey,
  name,
  query,
}: {
  kind: 'artist' | 'track';
  entityKey: string;
  name: string;
  query: string;
}) {
  const headingId = useId();
  const today = useQuery({
    queryKey: ['on-this-day', query],
    queryFn: async () => {
      const body = await api<OnThisDay>('/api/on-this-day?' + query);
      if (!body || !Array.isArray(body.years) || typeof body.day !== 'string')
        throw new Error('Unexpected response.');
      return body;
    },
  });
  const data = today.data;
  if (!data) return null;
  const places = data.years.flatMap((year) => {
    const list = kind === 'artist' ? year.artists : year.songs;
    const entry = list.find((other) => other.key === entityKey);
    // Ties share a place, as the chart's places do.
    const place =
      entry && 1 + list.filter((other) => other.events > entry.events).length;
    return entry && place ? [{ year: year.year, place, ...entry }] : [];
  });
  if (!places.length) return null;
  const day = dayName.format(new Date(data.day + 'T00:00:00Z'));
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
