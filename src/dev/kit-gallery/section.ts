import type { ReactNode } from 'react';

/**
 * One part's section of the kit gallery. Each `sections/<part>.tsx` exports
 * `title`, `order` and `Section`, and the gallery finds the files itself, so
 * a phase adds a file instead of editing a list.
 *
 * Order slots: the frozen kit 10–60 (Odometer 10, Flaps 20, Equalizer 30,
 * Vinyl 40, TierPill 50, Waveform 60); kit 2 70–100 (Turntable 70, TapeDeck
 * 80, TapeSpine 90, Sleeve 100); phase 2 200–299, phase 3 300–399, phase 4
 * 400–499 and phase 5 500–599. The shared primitives of `components/ui`
 * take 600–699.
 */
export type SectionModule = {
  title: string;
  order: number;
  Section: () => ReactNode;
};
