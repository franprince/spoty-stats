import { identityColor } from '../components/motion/identityColor';
import { soundtrackFps, type SoundtrackData } from '../shared/soundtrack';

export function soundtrackFrame(data: SoundtrackData, frame: number) {
  const last = data.options.seconds * soundtrackFps - 1;
  const intro = 2 * soundtrackFps;
  const outro = 4 * soundtrackFps;
  const progress = Math.max(
    0,
    Math.min(1, (frame - intro) / Math.max(1, last - intro - outro)),
  );
  const position = progress * (data.steps.length - 1);
  const index = Math.floor(position);
  const a = data.steps[index];
  const b = data.steps[Math.min(index + 1, data.steps.length - 1)];
  const t = position - index;
  const eased = t * t * (3 - 2 * t);
  const previous = new Map(a.artists.map((artist) => [artist.key, artist]));
  const next = new Map(b.artists.map((artist) => [artist.key, artist]));
  const keys = new Set([...previous.keys(), ...next.keys()]);
  const artists = [...keys]
    .map((key) => {
      const from = previous.get(key),
        to = next.get(key);
      const rankA = Math.min(
        data.options.top + 1,
        from?.rank ?? data.options.top + 1,
      );
      const rankB = Math.min(
        data.options.top + 1,
        to?.rank ?? data.options.top + 1,
      );
      return {
        key,
        name: (to ?? from)!.name,
        value: (from?.value ?? 0) * (1 - eased) + (to?.value ?? 0) * eased,
        rank: rankA * (1 - eased) + rankB * eased,
      };
    })
    .filter((a) => a.rank < data.options.top && a.value > 0);
  return {
    artists,
    milestone:
      soundtrackMilestones(data).find(
        (moment) =>
          moment.index ===
          (t < 0.5 ? index : Math.min(index + 1, data.steps.length - 1)),
      ) ?? null,
    step: t < 0.5 ? a : b,
    progress,
    intro: frame < intro,
    outro: frame >= last - outro,
    max: Math.max(
      1,
      ...a.artists.map((a) => a.value),
      ...b.artists.map((a) => a.value),
    ),
  };
}
export function artistColor(key: string, theme: 'light' | 'dark' = 'dark') {
  // Keep the public theme argument for existing preview/export callers.
  void theme;
  return identityColor(key);
}

export interface SoundtrackMilestone {
  index: number;
  date: string;
  text: string;
}
const milestoneCache = new WeakMap<SoundtrackData, SoundtrackMilestone[]>();
/** Uses only the frozen ranking checkpoints shared by preview and export. */
export function soundtrackMilestones(
  data: SoundtrackData,
): SoundtrackMilestone[] {
  const cached = milestoneCache.get(data);
  if (cached) return cached;
  const moments: SoundtrackMilestone[] = [];
  let lastIndex = -Infinity;
  const spacing = Math.max(1, Math.ceil(data.steps.length / 8));
  for (let index = 1; index < data.steps.length; index++) {
    const step = data.steps[index];
    const prior = data.steps[index - 1];
    const maximum = Math.max(0, ...step.artists.map((artist) => artist.value));
    const priorMaximum = Math.max(
      0,
      ...prior.artists.map((artist) => artist.value),
    );
    const leaders = step.artists.filter(
      (artist) => artist.value === maximum && maximum > 0,
    );
    const oldLeaders = new Set(
      prior.artists
        .filter((artist) => artist.value === priorMaximum && priorMaximum > 0)
        .map((artist) => artist.key),
    );
    const changed = leaders.some((artist) => !oldLeaders.has(artist.key));
    const oldDisplayed = new Set(
      prior.artists
        .filter((artist) => artist.rank < data.options.top && artist.value > 0)
        .map((artist) => artist.key),
    );
    const entries = step.artists.filter(
      (artist) =>
        artist.rank < data.options.top &&
        artist.value > 0 &&
        !oldDisplayed.has(artist.key),
    );
    if (index - lastIndex < spacing || (!changed && !entries.length)) continue;
    const text = changed
      ? `${leaders.map((artist) => artist.name).join(' & ')} ${leaders.length > 1 ? 'share the lead' : 'takes the lead'} in this ranking window`
      : `${entries.map((artist) => artist.name).join(' & ')} ${entries.length > 1 ? 'enter' : 'enters'} the displayed top ${data.options.top}`;
    moments.push({ index, date: step.date, text });
    lastIndex = index;
  }
  milestoneCache.set(data, moments);
  return moments;
}
