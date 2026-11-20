import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { KitGallery } from '../../src/dev/kit-gallery/KitGallery';
import { MOMENT_MS } from '../../src/components/motion/useMoment';

const KIT = [
  'Odometer',
  'Flaps',
  'Equalizer',
  'Vinyl',
  'TierPill',
  'Waveform',
  'Turntable',
  'TapeDeck',
  'TapeSpine',
  'Sleeve',
  'Medal',
  'Plaque',
  'Countdown',
  'Shelf',
];

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  vi.useRealTimers();
});

it('shows each kit part as a section of tiles, in kit order', () => {
  render(<KitGallery />);
  expect(
    screen.getByRole('heading', { level: 1, name: 'Kit gallery' }),
  ).toBeInTheDocument();
  const parts = screen
    .getAllByRole('heading', { level: 2 })
    .map((h) => h.textContent!);
  expect(parts.slice(0, KIT.length)).toEqual(KIT);
  for (const part of parts)
    expect(
      within(screen.getByRole('region', { name: part })).getAllByRole('article')
        .length,
    ).toBeGreaterThan(0);
});

it("replays one tile's moment without touching the others", async () => {
  vi.useFakeTimers();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  render(<KitGallery />);
  act(() => vi.advanceTimersByTime(MOMENT_MS));
  expect(document.querySelector("[data-moment='play']")).toBeNull();
  const tile = within(
    screen.getByRole('region', { name: 'Odometer' }),
  ).getAllByRole('article')[0];
  await user.click(within(tile).getByRole('button', { name: 'Replay' }));
  expect(tile).toHaveAttribute('data-moment', 'play');
  expect(document.querySelectorAll("[data-moment='play']")).toHaveLength(1);
});

it('follows the theme and the motion choice', async () => {
  const user = userEvent.setup();
  render(<KitGallery />);
  const html = document.documentElement;
  const before = html.dataset.theme;
  await user.click(screen.getByRole('switch', { name: 'Dark mode' }));
  expect(html.dataset.theme).not.toBe(before);
  expect(
    screen.getAllByRole('button', { name: 'Replay' }).length,
  ).toBeGreaterThan(0);
  await user.click(
    screen.getByRole('checkbox', { name: 'Reduce graph motion' }),
  );
  expect(html).toHaveAttribute('data-reduce-motion');
  expect(screen.queryAllByRole('button', { name: 'Replay' })).toHaveLength(0);
  expect(document.querySelector("[data-moment='play']")).toBeNull();
});

it('is mounted only in development, ahead of the app', () => {
  const main = readFileSync('src/main.tsx', 'utf8');
  expect(main).toMatch(
    /if \(\s*import\.meta\.env\.DEV &&\s*new URLSearchParams\(location\.search\)\.get\('kit'\) === 'gallery'\s*\)/,
  );
  expect(main).toMatch(/import\('\.\/dev\/kit-gallery\/KitGallery'\)/);
  expect(main).not.toMatch(/^import .*dev\/kit-gallery/m);
});
