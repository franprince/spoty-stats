import { soundtrackFps, type SoundtrackData } from '../shared/soundtrack';

const clamp = (n: number) => Math.max(0, Math.min(1, n));

/** Time each pass to the intersection of the two scores. Ranks can cross several
 * lanes in a month. Summing pairwise passes keeps those moves in score order. */
function pass(t: number, before: number, after: number, duration: number) {
  const crossing = before === after ? 0.5 : before / (before - after);
  const half = Math.min(0.5, 8 / duration);
  const middle = Math.max(half, Math.min(1 - half, crossing));
  const x = clamp((t - middle + half) / (2 * half));
  return x * x * (3 - 2 * x);
}

export function raceFrame({ options, steps }: SoundtrackData, frame: number) {
  const end = (options.seconds - 2) * soundtrackFps;
  const start = soundtrackFps / 2;
  const progress = clamp((frame - start) / (end - start));
  // The server includes the first day separately. Open on the first monthly
  // snapshot when both checkpoints describe the same month.
  const offset =
    steps[1]?.date.slice(0, 7) === steps[0].date.slice(0, 7) ? 1 : 0;
  const intervals = steps.length - 1 - offset;
  const position = progress * intervals;
  const from = steps[offset + Math.floor(position)];
  const to = steps[offset + Math.ceil(position)];
  // A calendar year starts afresh. Never tween December's hours into January.
  const reset =
    options.mode === 'year' && from.date.slice(0, 4) !== to.date.slice(0, 4);
  const t = reset ? 1 : position % 1;
  const duration = (end - start) / Math.max(1, intervals);
  const previous = new Map(from.artists.map((a) => [a.key, a]));
  const next = new Map(to.artists.map((a) => [a.key, a]));
  const rows = [...new Set([...previous.keys(), ...next.keys()])].map((key) => {
    const a = previous.get(key),
      b = next.get(key);
    const before = a?.value ?? 0,
      after = b?.value ?? 0;
    return {
      key,
      name: (b ?? a)!.name,
      before,
      after,
      value: reset ? after : before + (after - before) * t,
      first: a?.rank ?? previous.size + b!.rank,
      last: b?.rank ?? next.size + a!.rank,
    };
  });
  const artists = rows
    .map((row) => {
      let rank = 0;
      for (const other of rows) {
        const wasAhead = other.first < row.first;
        const isAhead = other.last < row.last;
        if (wasAhead === isAhead) {
          if (wasAhead) rank++;
        } else {
          const transition = pass(
            t,
            row.before - other.before,
            row.after - other.after,
            duration,
          );
          rank += wasAhead ? 1 - transition : transition;
        }
      }
      return { ...row, rank, rising: row.first > row.last };
    })
    .filter((row) => row.rank < options.top && row.value > 0)
    .sort((a, b) => b.value - a.value || a.rank - b.rank);

  const [first, second] = artists;
  // Floating point interpolation can put tied totals a few ulps apart.
  const tied = second && Math.abs(first.value - second.value) < 1e-10;
  const leader = tied ? undefined : first;
  const prior = from.artists[0];
  const takeover =
    !reset &&
    prior &&
    leader &&
    prior.key !== leader.key &&
    prior.value !== from.artists[1]?.value;
  // Paint climbers last. Fade the row they pass before it can cut through text.
  const layers = [...artists].sort(
    (a, b) => Number(a.rising) - Number(b.rising) || a.value - b.value,
  );
  const lanes = layers.map((artist, i) => {
    let opacity = clamp(options.top - artist.rank);
    for (let j = i + 1; j < layers.length; j++) {
      const distance = Math.abs(artist.rank - layers[j].rank);
      opacity = Math.min(opacity, clamp((distance - 0.55) / 0.45));
    }
    return { ...artist, opacity };
  });
  return {
    lanes,
    artists,
    leader,
    takeover,
    step: to,
    progress,
    finished: frame >= end,
  };
}
