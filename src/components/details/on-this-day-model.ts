import type { QueryClient } from '@tanstack/react-query';
import type { OnThisDay } from '../../shared/on-this-day';
import type { EntityOnThisDay, EntityOnThisDayPlace } from '../../shared/types';

export type ResolvedDetailsOnThisDay = {
  dayIso: string;
  places: EntityOnThisDayPlace[];
};

/**
 * Resolves the years an artist or song placed in the top three on today's date,
 * preferring the embedded `/api/entity` payload and falling back passively to
 * already-cached `['on-this-day', query]` data without starting a fetch.
 */
export function resolveDetailsOnThisDay({
  kind,
  entityKey,
  query,
  onThisDay,
  client,
}: {
  kind: 'artist' | 'track';
  entityKey: string;
  query: string;
  onThisDay?: EntityOnThisDay | null;
  client: QueryClient;
}): ResolvedDetailsOnThisDay | null {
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
    ) {
      return null;
    }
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
  return { dayIso, places };
}
