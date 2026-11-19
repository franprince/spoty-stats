import type { HomeMonth } from '../../shared/home-timeline';

const previous = (month: string) => {
  const [year, m] = month.split('-').map(Number);
  return m === 1
    ? `${year - 1}-12`
    : `${year}-${String(m - 1).padStart(2, '0')}`;
};

/**
 * How many consecutive calendar months, ending at `month`, the same artist
 * led. A month without recorded listening ends the run: no record is not a
 * month at the top. `open` means the run reaches the first month shown, so it
 * may be longer than the timeline can tell.
 */
export function leadRun(months: HomeMonth[], month: string) {
  const byMonth = new Map(months.map((m) => [m.month, m]));
  const key = byMonth.get(month)?.leaders[0]?.key;
  if (!key) return null;
  let length = 1;
  let cursor = previous(month);
  for (;;) {
    const earlier = byMonth.get(cursor);
    if (!earlier) break;
    if (!earlier.events || earlier.leaders[0]?.key !== key)
      return { months: length, open: false };
    length++;
    cursor = previous(cursor);
  }
  const first = months.reduce(
    (min, m) => (m.month < min ? m.month : min),
    month,
  );
  // Running off a hole in the list is not the start of the timeline.
  return { months: length, open: cursor < first };
}
