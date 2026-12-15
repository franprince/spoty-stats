import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ArtistRace } from '../../src/video/ArtistRace';
import { raceFrame } from '../../src/video/race';
import type {
  SoundtrackData,
  SoundtrackStep,
} from '../../src/shared/soundtrack';

function step(date: string, scores: Record<string, number>): SoundtrackStep {
  return {
    date,
    from: '2025-01-01',
    events: 1,
    new_events: 1,
    partial: false,
    unknown_events: 0,
    artists: Object.entries(scores).map(([key, value], rank) => ({
      name: key,
      key,
      rank,
      value,
    })),
  };
}

const data: SoundtrackData = {
  options: {
    title: 'On repeat',
    mode: 'cumulative',
    theme: 'mixtape',
    top: 7,
    period: 'full',
    metric: 'hours',
    from: '2025-01-01',
    to: '2025-02-28',
    seconds: 15,
    timezone: 'UTC',
    language: 'en',
    exclude_genres: [],
    exclude_artists: [],
  },
  steps: [
    step('2025-01-01', { A: 1 }),
    step('2025-01-31', { A: 12, B: 8 }),
    step('2025-02-28', { B: 26, A: 15 }),
  ],
  bounds: {
    revision: 1,
    timezone: 'UTC',
    from: '2025-01-01',
    to: '2025-02-28',
    first: null,
    last: null,
  },
  revision: 1,
  events: 3,
  measured_ms: 41 * 3600000,
  unknown_events: 0,
};

it('times passes to the value crossing, leaves ties unclaimed and holds the final ranking', () => {
  const opening = raceFrame(data, 0);
  expect(opening.artists.map((a) => a.name)).toEqual(['A', 'B']);
  // After the 15-frame opening B closes a 4-hour gap in 4/15 of 375 frames.
  expect(raceFrame(data, 114).leader?.key).toBe('A');
  const tied = raceFrame(data, 115);
  expect(tied.leader).toBeUndefined();
  expect(tied.lanes.map((a) => a.opacity)).toEqual([0, 1]);
  expect(raceFrame(data, 116)).toMatchObject({
    leader: { name: 'B' },
    takeover: true,
  });
  expect(raceFrame(data, 390)).toEqual(raceFrame(data, 449));
  expect(
    raceFrame(data, 449).artists.map((a) => [a.key, a.value, a.rank]),
  ).toEqual([
    ['B', 26, 0],
    ['A', 15, 1],
  ]);
});

it('starts a fresh year without interpolating scores across the reset', () => {
  const year = {
    ...data,
    options: { ...data.options, mode: 'year' as const },
    steps: [step('2024-12-31', { A: 350 }), step('2025-01-31', { B: 4 })],
  };
  const current = raceFrame(year, 50);
  expect(current.artists).toHaveLength(1);
  expect(current.leader).toMatchObject({ key: 'B', value: 4, rank: 0 });
  expect(current.takeover).toBeFalsy();
});

it.each(['mixtape', 'phase-shift', 'night-drive'] as const)(
  'renders %s deterministically at each density, including empty hours',
  (theme) => {
    for (const top of [5, 7, 10] as const) {
      const artists = Object.fromEntries(
        Array.from({ length: 12 }, (_, i) => ['Artist ' + i, 12 - i]),
      );
      const sample = {
        ...data,
        options: { ...data.options, theme, top },
        steps: [step('2025-02-28', artists)],
      };
      const draw = () =>
        renderToStaticMarkup(
          <ArtistRace data={sample} theme={theme} frame={90} />,
        );
      const markup = draw();
      expect(markup).toBe(draw());
      expect(markup).toContain('Artist ' + (top - 1));
      expect(markup).not.toContain('Artist ' + top);
      expect(markup).not.toMatch(/NaN|Infinity/);
    }
    const gap = {
      ...data,
      unknown_events: 2,
      steps: [{ ...step('2025-02-28', {}), new_events: 0, partial: true }],
    };
    const empty = renderToStaticMarkup(
      <ArtistRace data={gap} theme={theme} frame={0} />,
    );
    expect(empty).toContain('No measured listening');
    expect(empty).toContain('Partial window');
    expect(empty).toContain('No new records');
    expect(empty).toContain('2 events excluded from hours');
    const spanish = (frame: number, patch = {}) =>
      renderToStaticMarkup(
        <ArtistRace
          data={{
            ...data,
            ...patch,
            options: { ...data.options, language: 'es' },
          }}
          theme={theme}
          frame={frame}
        />,
      );
    const vacio = spanish(0, gap);
    expect(vacio).toMatch(/febrero/i);
    for (const text of [
      'Sin escucha medida en esta ventana',
      'Ventana parcial',
      'Sin registros nuevos',
      '2 sin duración medida',
      'Desde 2025-01-01 · horas',
    ])
      expect(vacio).toContain(text);
    expect(vacio).not.toMatch(/No measured|Partial|GAP|ON REPEAT/);
    // 4,3 h: the decimal comma follows the language.
    expect(spanish(60)).toMatch(/A lidera por \d,\d h/);
    expect(spanish(449)).toContain('B termina primero');
  },
);
