import type { HomeMonth } from '../../shared/home-timeline';
import type { WaveBand, WaveBar, WaveTag } from '../motion/Waveform';
import { identityColor } from '../motion/identityColor';
import { dayName } from '../moments/panel-query';
import { pct, shortMonthName, tileLabel } from './format';
import type { TimelineNames } from './names-types';

const byMonth = (months: HomeMonth[]) =>
  [...months].sort((a, b) => a.month.localeCompare(b.month));
/** The month's leader, when it had listening and one is known. */
const leaderOf = (m: HomeMonth) => (m.events > 0 ? m.leaders[0] : undefined);

/**
 * One bar per month, oldest first: as tall as its counted listens, in its
 * leader's colour, outlined when partial, faded when it had few listens, and
 * a gap when it had none. Each year's label starts at its first month.
 */
export function monthBars(
  months: HomeMonth[],
  names?: TimelineNames | null,
): WaveBar[] {
  const sorted = byMonth(months);
  return sorted.map((m, index) => {
    const lead = leaderOf(m);
    const year = m.month.slice(0, 4);
    return {
      key: m.month,
      value: m.events,
      label: tileLabel(m) + (names?.label(m.month) ?? ''),
      color: lead ? identityColor(lead.key) : undefined,
      disabled: !m.events,
      hollow: m.events > 0 && m.partial,
      faded: m.events > 0 && !m.partial && !m.supported,
      tick: index === 0 || m.month.endsWith('-01') ? year : undefined,
      live: index === sorted.length - 1 && m.events > 0 ? true : undefined,
    };
  });
}

/**
 * Runs of consecutive months the same artist led, as bands under the bars. A
 * month without listening, or without a known leader, ends the run.
 */
export function monthReigns(months: HomeMonth[]): WaveBand[] {
  const runs: (WaveBand & { key: string })[] = [];
  byMonth(months).forEach((m, index) => {
    const lead = leaderOf(m);
    const last = runs.at(-1);
    if (!lead) return;
    if (last && last.key === lead.key && last.start + last.span === index)
      last.span++;
    else
      runs.push({
        key: lead.key,
        start: index,
        span: 1,
        color: identityColor(lead.key),
        label: lead.name,
      });
  });
  return runs.map(({ start, span, color, label }) => ({
    start,
    span,
    color,
    label,
    ...(span >= 2 && { detail: `, ${span} months in a row` }),
  }));
}

/** The playhead's tag at the end of the listening: the last listen's day. */
export const restTag = (to: string): WaveTag => ({
  title: 'Last listen',
  text: dayName(to),
});

/** The playhead's tag over a month: its leader and share. */
export function monthTag(m: HomeMonth): WaveTag {
  const lead = leaderOf(m);
  const title = shortMonthName(m.month);
  return lead
    ? {
        title,
        text: `${lead.name} ${pct(lead.share)}`,
        color: identityColor(lead.key),
      }
    : { title };
}
