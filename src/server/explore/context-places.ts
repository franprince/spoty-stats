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

const COUNTRY_MISSING = 0;
const COUNTRY_PLACEHOLDER = 1;
const COUNTRY_UNRECOGNIZED = 2;
const COUNTRY_RECOGNIZED = 3;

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
  lastDay: string;
  lastMonth: string;
  lastMonthCount: number;
  days: Set<string>;
  months: Map<string, number>;
};

function createTally(day: string, month: string): Tally {
  const days = new Set<string>();
  days.add(day);
  return {
    events: 1,
    first: day,
    last: day,
    lastDay: day,
    lastMonth: month,
    lastMonthCount: 1,
    days,
    months: new Map(),
  };
}

function addTally(item: Tally, day: string, month: string) {
  item.events++;
  if (day !== item.lastDay) {
    if (day < item.first) item.first = day;
    if (day > item.last) item.last = day;
    item.lastDay = day;
    item.days.add(day);
  }
  if (month === item.lastMonth) {
    item.lastMonthCount++;
  } else {
    item.months.set(
      item.lastMonth,
      (item.months.get(item.lastMonth) ?? 0) + item.lastMonthCount,
    );
    item.lastMonth = month;
    item.lastMonthCount = 1;
  }
}

function flushTally(item: Tally) {
  if (item.lastMonthCount > 0) {
    item.months.set(
      item.lastMonth,
      (item.months.get(item.lastMonth) ?? 0) + item.lastMonthCount,
    );
    item.lastMonthCount = 0;
  }
}

function add(map: Map<string, Tally>, key: string, day: string, month: string) {
  const item = map.get(key);
  if (!item) {
    map.set(key, createTally(day, month));
    return;
  }
  addTally(item, day, month);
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

const familyIndexByKey = new Map<PlatformFamily, number>(
  platformFamilies.map(({ key }, i) => [key, i]),
);

/** Device families and connection countries of counted extended events, by local month. */
export function createContextPlaces(analytics: Analytics, index: ContextIndex) {
  const platformField = fieldAt('platform');
  const countryField = fieldAt('country');
  return (filters: Filters): ContextPlaces => {
    const data = analytics.exploreData(filters);
    const eligible = new Map<string, number>();
    const families = new Map<string, Tally>();
    const countries = new Map<string, Tally>();
    let eligibleTotal = 0,
      supplied = 0,
      recognized = 0,
      placeholder = 0,
      missing = 0,
      first = '',
      last = '';

    let prevDay = '';
    let prevMonth = '';
    let curMonthEligible = 0;

    const flushEligibleMonth = () => {
      if (curMonthEligible > 0 && prevMonth) {
        eligible.set(
          prevMonth,
          (eligible.get(prevMonth) ?? 0) + curMonthEligible,
        );
        curMonthEligible = 0;
      }
    };

    const recordMonth = (day: string) => {
      if (day !== prevDay) {
        prevDay = day;
        const nextM = day.slice(0, 7);
        if (nextM !== prevMonth) {
          flushEligibleMonth();
          prevMonth = nextM;
          if (!first || prevMonth < first) first = prevMonth;
          if (prevMonth > last) last = prevMonth;
        }
      }
      curMonthEligible++;
      return prevMonth;
    };

    const rawEntries: [string, PlatformFamily, number][] = [];
    const scan = index.prepare(data.statisticalAll);
    if (scan) {
      const platformDict = scan.dicts[platformField];
      const countryDict = scan.dicts[countryField];
      const platformCol = scan.columns[platformField];
      const countryCol = scan.columns[countryField];

      const platformFamilyByCode = new Array<PlatformFamily>(
        platformDict.length,
      );
      const platformFamilyIdxByCode = new Uint8Array(platformDict.length);
      for (let code = 1; code < platformDict.length; code++) {
        const fam = platformFamily(platformDict[code]);
        platformFamilyByCode[code] = fam;
        platformFamilyIdxByCode[code] = familyIndexByKey.get(fam)!;
      }
      const rawCounts = new Uint32Array(platformDict.length);
      const familyTallies = new Array<Tally | undefined>(
        platformFamilies.length,
      );

      const countryKeys: string[] = [];
      const countryIdByKey = new Map<string, number>();
      const countryIdByCode = new Uint32Array(countryDict.length);
      const countryKindByCode = new Uint8Array(countryDict.length);
      for (let code = 0; code < countryDict.length; code++) {
        const rawCountry = countryDict[code];
        const key = countryKey(rawCountry);
        let cid = countryIdByKey.get(key);
        if (cid === undefined) {
          cid = countryKeys.length;
          countryKeys.push(key);
          countryIdByKey.set(key, cid);
        }
        countryIdByCode[code] = cid;
        if (!rawCountry) countryKindByCode[code] = COUNTRY_MISSING;
        else if (key === UNKNOWN) countryKindByCode[code] = COUNTRY_PLACEHOLDER;
        else if (key === UNRECOGNIZED)
          countryKindByCode[code] = COUNTRY_UNRECOGNIZED;
        else countryKindByCode[code] = COUNTRY_RECOGNIZED;
      }
      const countryTallies = new Array<Tally | undefined>(countryKeys.length);

      scan.forEachRow(data.rows, (row, slot) => {
        eligibleTotal++;
        const day = data.local(row.occurred_at).day;
        const month = recordMonth(day);

        const pCode = platformCol[slot];
        if (pCode !== 0) {
          supplied++;
          rawCounts[pCode]++;
          const fIdx = platformFamilyIdxByCode[pCode];
          const existing = familyTallies[fIdx];
          if (existing) addTally(existing, day, month);
          else familyTallies[fIdx] = createTally(day, month);
        }

        const cCode = countryCol[slot];
        const cKind = countryKindByCode[cCode];
        if (cKind === COUNTRY_MISSING) missing++;
        else if (cKind === COUNTRY_PLACEHOLDER) placeholder++;
        else if (cKind === COUNTRY_RECOGNIZED) recognized++;
        const cId = countryIdByCode[cCode];
        const existingCountry = countryTallies[cId];
        if (existingCountry) addTally(existingCountry, day, month);
        else countryTallies[cId] = createTally(day, month);
      });

      flushEligibleMonth();
      for (let i = 0; i < platformFamilies.length; i++) {
        const item = familyTallies[i];
        if (item) {
          flushTally(item);
          families.set(platformFamilies[i].key, item);
        }
      }
      for (let i = 0; i < countryKeys.length; i++) {
        const item = countryTallies[i];
        if (item) {
          flushTally(item);
          countries.set(countryKeys[i], item);
        }
      }
      for (let code = 1; code < platformDict.length; code++) {
        const count = rawCounts[code];
        if (count > 0) {
          rawEntries.push([
            platformDict[code],
            platformFamilyByCode[code],
            count,
          ]);
        }
      }
    } else {
      const raw = new Map<string, number>();
      const known = new Map<string, PlatformFamily>();
      index.streamFiltered(data.rows, (row, labels) => {
        eligibleTotal++;
        const day = data.local(row.occurred_at).day;
        const month = recordMonth(day);
        const platform = labels[platformField];
        if (platform) {
          supplied++;
          raw.set(platform, (raw.get(platform) ?? 0) + 1);
          let family = known.get(platform);
          if (!family) known.set(platform, (family = platformFamily(platform)));
          add(families, family, day, month);
        }
        const country = labels[countryField];
        const code = countryKey(country);
        if (!country) missing++;
        else if (code === UNKNOWN) placeholder++;
        else if (code !== UNRECOGNIZED) recognized++;
        add(countries, code, day, month);
      });
      flushEligibleMonth();
      for (const item of families.values()) flushTally(item);
      for (const item of countries.values()) flushTally(item);
      for (const [name, count] of raw) {
        rawEntries.push([name, known.get(name)!, count]);
      }
    }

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
    const ordered = rawEntries.sort(
      (a, b) => b[2] - a[2] || a[0].localeCompare(b[0]),
    );
    return {
      selection: data.rows.length,
      eligible: eligibleTotal,
      months,
      devices: {
        supplied,
        families: familyOrder,
        raw: ordered.slice(0, RAW).map(([name, family, count]) => ({
          name,
          family,
          count,
        })),
        raw_more: {
          values: Math.max(0, ordered.length - RAW),
          events: ordered
            .slice(RAW)
            .reduce((sum, [, , count]) => sum + count, 0),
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
