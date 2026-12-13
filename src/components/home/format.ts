import type { HomeMonth } from '../../shared/home-timeline';
// Use the same separators in the server HTML and every browser locale.
export const number = new Intl.NumberFormat('en-US').format;

const longMonth = new Intl.DateTimeFormat('en', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
export const date = (month: string) => new Date(month + '-01T00:00:00Z');
/** Months are local calendar labels already, so format them in UTC. */
export const monthName = (month: string) => longMonth.format(date(month));
const shortMonth = new Intl.DateTimeFormat('en', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
/** "Feb 2025". */
export const shortMonthName = (month: string) => shortMonth.format(date(month));
const monthOnly = new Intl.DateTimeFormat('en', {
  month: 'short',
  timeZone: 'UTC',
});
/** "Feb". */
export const monthShort = (month: string) => monthOnly.format(date(month));
export const listens = (n: number) =>
  `${number(n)} ${n === 1 ? 'listen' : 'listens'}`;
/** A share of 0.357 as "35.7%". */
export const shareText = (value: number) => (value * 100).toFixed(1) + '%';
export const pct = (share: number) => `${Math.round(share * 100)}%`;

export function tileLabel(m: HomeMonth) {
  if (!m.events) return `${monthName(m.month)}: no recorded listening`;
  const lead = m.leaders[0];
  return [
    `${monthName(m.month)}: ${lead ? `${lead.name} ${pct(lead.share)}` : 'artist unknown'}, ${number(m.events)} listens`,
    m.partial ? 'partial month' : !m.supported ? 'few listens' : '',
  ]
    .filter(Boolean)
    .join(', ');
}
