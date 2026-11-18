import type { Filters } from '../../shared/types';
import {
  platformFamilies,
  type ContextMix,
  type ContextPlaces,
  type ContextSeries,
  type PlatformFamily,
} from '../../shared/explore-context';
import { ISO_COUNTRIES } from '../../shared/countries';
import { nextMonth } from '../story-values';
import type { Analytics } from './shared';
import { fieldAt, type ContextIndex } from './context-index';
import { platformFamily } from './platform-family';

const RAW = 12;
const MAX_MONTHS = 600;
const UNKNOWN = 'unknown';
const UNRECOGNIZED = 'unrecognized';

let regions: Intl.DisplayNames | undefined;
try {
  regions = new Intl.DisplayNames(['en'], { type: 'region' });
} catch {
  // Without region names the two-letter code itself is shown.
}
/** English name of an ISO 3166-1 code; any other two letters stay as written. */
export function countryName(code: string) {
  if (code === UNKNOWN) return 'Unknown';
  if (code === UNRECOGNIZED) return 'Unrecognized value';
  if (!ISO_COUNTRIES.has(code)) return code;
  try {
    return regions?.of(code) || code;
  } catch {
    return code;
  }
}
/** `ZZ` and a missing value are Unknown; only two letters count as a code. */
export function countryKey(value: string | undefined) {
  const code = (value ?? '').toUpperCase();
  if (!code || code === 'ZZ') return UNKNOWN;
  return /^[A-Z]{2}$/.test(code) ? code : UNRECOGNIZED;
}

type Tally = {
  events: number;
  first: string;
  last: string;
  days: Set<string>;
  months: Map<string, number>;
};
function add(map: Map<string, Tally>, key: string, day: string) {
  let item = map.get(key);
  if (!item) {
    item = {
      events: 0,
      first: day,
      last: day,
      days: new Set(),
      months: new Map(),
    };
    map.set(key, item);
  }
  const month = day.slice(0, 7);
  item.events++;
  if (day < item.first) item.first = day;
  if (day > item.last) item.last = day;
  item.days.add(day);
  item.months.set(month, (item.months.get(month) ?? 0) + 1);
}
const series = (key: string, name: string, item: Tally): ContextSeries => ({
  key,
  name,
  events: item.events,
  days: item.days.size,
  first_day: item.first,
  last_day: item.last,
});
const mix = (
  order: ContextSeries[],
  tallies: Map<string, Tally>,
  month: string,
): ContextMix[] =>
  order.flatMap(({ key }) => {
    const count = tallies.get(key)!.months.get(month);
    return count ? [{ key, count }] : [];
  });

/** Device families and connection countries of counted extended events, by local month. */
export function createContextPlaces(analytics: Analytics, index: ContextIndex) {
  const platformField = fieldAt('platform');
  const countryField = fieldAt('country');
  return (filters: Filters): ContextPlaces => {
    const data = analytics.exploreData(filters);
    const times = new Map<string, number>();
    for (const row of data.rows)
      if (row.source === 'extended') times.set(row.id, row.occurred_at);
    const eligible = new Map<string, number>();
    const families = new Map<string, Tally>();
    const countries = new Map<string, Tally>();
    const raw = new Map<string, number>();
    const known = new Map<string, PlatformFamily>();
    let supplied = 0,
      recognized = 0,
      placeholder = 0,
      missing = 0,
      first = '',
      last = '';
    index.each(data.statisticalAll, (id, labels) => {
      const at = times.get(id);
      if (at === undefined) return;
      const day = data.local(at).day;
      const month = day.slice(0, 7);
      eligible.set(month, (eligible.get(month) ?? 0) + 1);
      if (!first || month < first) first = month;
      if (month > last) last = month;
      const platform = labels[platformField];
      if (platform) {
        supplied++;
        raw.set(platform, (raw.get(platform) ?? 0) + 1);
        let family = known.get(platform);
        if (!family) known.set(platform, (family = platformFamily(platform)));
        add(families, family, day);
      }
      const country = labels[countryField];
      const code = countryKey(country);
      if (!country) missing++;
      else if (code === UNKNOWN) placeholder++;
      else if (code !== UNRECOGNIZED) recognized++;
      add(countries, code, day);
    });
    const familyOrder = platformFamilies.flatMap(({ key, name }) => {
      const item = families.get(key);
      return item ? [series(key, name, item)] : [];
    });
    const tail = (key: string) =>
      Number(key === UNKNOWN) * 2 + Number(key === UNRECOGNIZED);
    const countryOrder = [...countries]
      .sort(
        (a, b) =>
          tail(a[0]) - tail(b[0]) ||
          b[1].events - a[1].events ||
          a[0].localeCompare(b[0]),
      )
      .map(([key, item]) => series(key, countryName(key), item));
    const months: ContextPlaces['months'] = [];
    // A stray timestamp cannot stretch the axis: only the latest months are kept.
    const start =
      first && first < nextMonth(last, 1 - MAX_MONTHS)
        ? nextMonth(last, 1 - MAX_MONTHS)
        : first;
    if (start)
      for (let month = start; month <= last; month = nextMonth(month))
        months.push({
          month,
          eligible: eligible.get(month) ?? 0,
          devices: mix(familyOrder, families, month),
          places: mix(countryOrder, countries, month),
        });
    const ordered = [...raw].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    );
    return {
      selection: data.rows.length,
      eligible: times.size,
      months,
      devices: {
        supplied,
        families: familyOrder,
        raw: ordered.slice(0, RAW).map(([name, count]) => ({
          name,
          family: known.get(name)!,
          count,
        })),
        raw_more: {
          values: Math.max(0, ordered.length - RAW),
          events: ordered.slice(RAW).reduce((sum, [, count]) => sum + count, 0),
        },
      },
      places: {
        known: recognized,
        placeholder,
        missing,
        unrecognized: countries.get(UNRECOGNIZED)?.events ?? 0,
        countries: countryOrder,
      },
    };
  };
}
