import { number } from '../../../api';
import { identityColor } from '../../motion/identityColor';
import type { PressedMonth, PressedRecord, RecordFormat } from './eras';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** 'May' for '2024-05'. */
export const monthName = (month: string) =>
  MONTHS[Number(month.slice(5, 7)) - 1] ?? month;
/** 'May 2024' for '2024-05'. */
export const monthLong = (month: string) =>
  `${monthName(month)} ${month.slice(0, 4)}`;
/** 'May to August 2018', 'May 2018 to January 2019' or 'May 2018'. */
export function span(first: string, last: string) {
  if (first === last) return monthLong(first);
  if (first.slice(0, 4) === last.slice(0, 4))
    return `${monthName(first)} to ${monthLong(last)}`;
  return `${monthLong(first)} to ${monthLong(last)}`;
}
/** A spine's years: '2016' or '2016–17'. */
export const spineYears = (first: string, last: string) =>
  first.slice(0, 4) === last.slice(0, 4)
    ? first.slice(0, 4)
    : `${first.slice(0, 4)}–${last.slice(2, 4)}`;
/** A cover's years: '2016' or '2016–2017'. */
export const coverYears = (first: string, last: string) =>
  first.slice(0, 4) === last.slice(0, 4)
    ? first.slice(0, 4)
    : `${first.slice(0, 4)}–${last.slice(0, 4)}`;

export const FORMAT_NAME: Record<RecordFormat, string> = {
  single: 'Single',
  ep: 'EP',
  lp: 'LP',
  double: 'Double LP',
  box: 'Box set',
};
const lower = (format: RecordFormat) =>
  format === 'ep' || format === 'lp'
    ? FORMAT_NAME[format]
    : FORMAT_NAME[format].toLowerCase();
/** 'an EP', 'a double LP'. */
export const withArticle = (format: RecordFormat) =>
  `${format === 'ep' || format === 'lp' ? 'an' : 'a'} ${lower(format)}`;
/** 'An EP of 4 months'. */
export const formatSentence = (record: PressedRecord) => {
  const phrase = withArticle(record.format);
  const n = record.months.length;
  return `${phrase[0].toUpperCase()}${phrase.slice(1)} of ${n} ${n === 1 ? 'month' : 'months'}`;
};

export const plural = (count: number, word: string, many = `${word}s`) =>
  `${number(count)} ${count === 1 ? word : many}`;
/** Measured time as h:mm. */
export const clock = (ms: number) => {
  const minutes = Math.round(ms / 60000);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
};
/** Whole hours. */
export const wholeHours = (ms: number) => number(Math.round(ms / 3600000));
export const percent = (share: number) =>
  `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(share * 100)}%`;
/** '6 September 2015', for a calendar day. */
export const dayText = (day: string) =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(day + 'T12:00:00Z'));

/** A record's colour: its leader's, else its own. */
export const recordColor = (record: PressedRecord) =>
  identityColor(record.leader?.key ?? record.id);
/** A month's groove colour: the month's top artist. */
export const monthColor = (month: PressedMonth) =>
  month.leader ? identityColor(month.leader.key) : 'var(--line)';

/** The spine's spoken name: title, leader, format, span, and "now pressing". */
export function spineLabel(record: PressedRecord, pressing: boolean) {
  const by =
    record.leader && record.leader.name !== record.title
      ? `, ${record.leader.name}`
      : '';
  const kind = record.chapter ? 'a life chapter, ' : '';
  return `${record.title}${by}, ${kind}${withArticle(record.format)}, ${span(record.first, record.last)}${pressing ? ', now pressing' : ''}`;
}

export type Side = {
  letter: string;
  year: string;
  tracks: { month: PressedMonth; index: number }[];
};
/** A record's sides, one per calendar year. */
export function sidesOf(record: PressedRecord): Side[] {
  const sides: Side[] = [];
  record.months.forEach((month, index) => {
    const year = month.month.slice(0, 4);
    let side = sides[sides.length - 1];
    if (!side || side.year !== year) {
      side = {
        letter: String.fromCharCode(65 + (sides.length % 26)),
        year,
        tracks: [],
      };
      sides.push(side);
    }
    side.tracks.push({ month, index });
  });
  return sides;
}

/** Share of all listens in the months the leader led, and its best month. */
export function leadShare(record: PressedRecord) {
  const led = record.months.filter(
    (m) => m.leader && m.leader.key === record.leader?.key,
  );
  if (!led.length) return null;
  const events = led.reduce((sum, m) => sum + m.events, 0);
  const leader = led.reduce((sum, m) => sum + (m.leader?.events ?? 0), 0);
  const peak = led.reduce((a, b) =>
    (b.leader?.share ?? 0) > (a.leader?.share ?? 0) ? b : a,
  );
  return {
    share: events ? leader / events : 0,
    peak: peak.leader?.share ?? 0,
    peakMonth: peak.month,
  };
}
