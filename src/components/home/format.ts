import type { HomeMonth } from '../../shared/home-timeline';
import { number } from '../../api';

const longMonth = new Intl.DateTimeFormat('en', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
export const shortMonth = new Intl.DateTimeFormat('en', {
  month: 'short',
  timeZone: 'UTC',
});
export const date = (month: string) => new Date(month + '-01T00:00:00Z');
/** Months are local calendar labels already, so format them in UTC. */
export const monthName = (month: string) => longMonth.format(date(month));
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
