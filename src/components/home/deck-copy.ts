import type { HomeMonth, HomeSummary } from '../../shared/home-timeline';
import { number, listens, monthName } from './format';

/** Plain text, or the part the sentence stresses. */
export type Segment = string | { strong: string };

/**
 * The deck's sentence under the leader's name: the leader, how far ahead of
 * the next artist it is, and the top song. The summary says "Your leading
 * artist" (or "Leading artist" when read-only); a month names itself. `null`
 * without a leader.
 */
export function deckSentence(
  counts: Pick<HomeSummary, 'leaders' | 'songs'>,
  month: string | null,
  options?: { readOnly?: boolean },
): Segment[] | null {
  const [lead, second] = counts.leaders;
  if (!lead) return null;
  const when = month ? monthName(month) : null;
  const readOnly = Boolean(options?.readOnly);
  const gap = second ? lead.events - second.events : 0;
  let opening: Segment[];
  if (second && gap > 0)
    opening = [
      when
        ? `The leading artist of ${when}, `
        : readOnly
          ? 'Leading artist, '
          : 'Your leading artist, ',
      { strong: listens(gap) },
      ` ahead of ${second.name}.`,
    ];
  else if (second)
    opening = [
      when
        ? `Joint leading artist of ${when}, level with ${second.name} at `
        : readOnly
          ? `Joint leading artist, level with ${second.name} at `
          : `Your joint leading artist, level with ${second.name} at `,
      { strong: listens(lead.events) },
      '.',
    ];
  else
    opening = [
      when
        ? `The leading artist of ${when}.`
        : readOnly
          ? 'Leading artist.'
          : 'Your leading artist.',
    ];
  const song = counts.songs[0];
  if (!song) return opening;
  const artist = song.artist.trim();
  const by =
    artist && artist.toLowerCase() !== lead.name.trim().toLowerCase()
      ? ` by ${artist}`
      : '';
  return [
    ...opening,
    ` Most played song: ${song.name}${by}, ${listens(song.events)}.`,
  ];
}

const cjk = /[぀-ヿ㐀-鿿가-힯]/;
/** Names in kana, han or hangul keep their own spacing; long ones go a size down. */
export const nameFit = (name: string) => ({
  cjk: cjk.test(name),
  long: [...name].length > 16,
});

/** What to say about a month whose shares to be careful with. */
export function monthNote(month: HomeMonth): string | null {
  return month.partial
    ? 'Partial month: the selection or archive starts or ends inside it.'
    : !month.supported
      ? 'Fewer than 40 listens on 7 days: shares can swing on a few plays.'
      : null;
}

/** Measured time in whole hours, with thousands separators. */
export const wholeHours = (ms: number) => number(Math.round(ms / 3_600_000));
