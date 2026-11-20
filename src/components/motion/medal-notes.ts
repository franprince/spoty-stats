/**
 * One note's flight out of a medal: where it lands from the coin's centre
 * (`dx`, `dy`, in coin widths; negative `dy` is up), how far it turns on the
 * way (`r`, in degrees), when it leaves (`delay`, in ms after the medal
 * starts) and its glyph (`shape`: a crotchet, a quaver, a beamed pair or a
 * dot).
 */
export type NoteVector = {
  dx: number;
  dy: number;
  r: number;
  delay: number;
  shape: 0 | 1 | 2 | 3;
};

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * Fixed, uneven flights for `count` notes, so a burst looks thrown, not
 * plotted, and is the same on every visit. Most fan upward within 80° of
 * straight up; every fifth flies off at its own angle. Each leaves between
 * 200ms and 360ms in, as the coin lands, and flies for 1000ms, so every note
 * is gone within `MOMENT_MS`.
 */
export const noteVectors = (count: number): NoteVector[] =>
  Array.from({ length: count }, (_, i) => {
    const degrees =
      i % 5 === 0 ? (150 + i * 97) % 360 : -90 + 80 * Math.sin(i * 1.9);
    const angle = (degrees * Math.PI) / 180;
    const reach = 1.1 + 1.2 * Math.abs(Math.cos(i * 0.7));
    return {
      dx: round2(Math.cos(angle) * reach),
      dy: round2(Math.sin(angle) * reach),
      r: Math.round(70 * Math.sin(i * 2.3)),
      delay: 200 + Math.round(160 * Math.abs(Math.sin(i * 1.3))),
      shape: i % 7 === 6 ? 3 : ((i % 3) as 0 | 1 | 2),
    };
  });
