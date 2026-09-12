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
const palette = [
  '#71ccb0',
  '#e4b56f',
  '#a6a6ef',
  '#82badb',
  '#e79eaa',
  '#adc77e',
  '#d2a9db',
  '#91c6b8',
];
const paperPalette = [
  '#39846c',
  '#986323',
  '#6d67ad',
  '#417a9b',
  '#a45a6e',
  '#687b39',
  '#865c91',
  '#477d70',
];
export function artistColor(key: string, theme: 'light' | 'dark' = 'dark') {
  let hash = 0;
  for (const c of key) hash = (Math.imul(hash, 31) + c.codePointAt(0)!) | 0;
  return (theme === 'light' ? paperPalette : palette)[
    (hash >>> 0) % palette.length
  ];
}
