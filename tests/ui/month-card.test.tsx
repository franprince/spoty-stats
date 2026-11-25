import { afterEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Home } from '../../src/components/home/Home';
import { MonthCard } from '../../src/components/home/MonthCard';
import {
  cardEvidence,
  cardMeasured,
} from '../../src/components/home/month-card';
import * as exporter from '../../src/components/weekly-favorites';
import type { HomeMonth, HomeTimeline } from '../../src/shared/home-timeline';
import { homeReply } from './fixtures/home-panels';

vi.mock('../../src/components/home/record-wall-loader', () => ({
  useRecordWall: () => null,
}));

const leader = (key: string, events: number, share: number) => ({
  key,
  name: key.toUpperCase(),
  events,
  measured_ms: 0,
  share,
  time_share: 0,
});
const month = (extra: Partial<HomeMonth> = {}): HomeMonth => ({
  month: '2025-02',
  events: 50,
  measured_ms: 5400000,
  measured_events: 50,
  active_days: 9,
  partial: false,
  supported: true,
  leaders: [
    leader('alpha', 20, 0.4),
    leader('beta', 10, 0.2),
    leader('gamma', 10, 0.2),
    leader('delta', 4, 0.08),
    leader('epsilon', 3, 0.06),
    leader('zeta', 3, 0.06),
  ],
  songs: [
    { key: 's1', name: 'Song one', artist: 'ALPHA', events: 7, measured_ms: 0 },
    { key: 's2', name: 'Song two', artist: '', events: 1, measured_ms: 0 },
  ],
  albums: [],
  ...extra,
});
const media = {
  'artist:alpha': {
    image: 'https://i.scdn.co/image/alpha',
    kind: 'artist' as const,
    name: 'ALPHA',
    artwork_kind: 'artist' as const,
  },
};
const card = (value: HomeMonth, withMedia = true) =>
  render(
    <MonthCard month={value} media={withMedia ? media : {}} timezone="UTC" />,
  );
const download = () => screen.getByRole('button', { name: /Download/ });
function stubDownload() {
  const names: string[] = [];
  // jsdom has no object URLs; afterEach removes these again.
  URL.createObjectURL = vi.fn(() => 'blob:card');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    names.push(this.download);
  });
  return names;
}

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(URL, 'createObjectURL');
  Reflect.deleteProperty(URL, 'revokeObjectURL');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('shows the month, the leader with its share and denominator, next leaders and songs', () => {
  const { container } = card(month());
  const poster = screen.getByRole('img', {
    name: 'February 2025 — my month in music',
  });
  expect(within(poster).getByText('February 2025')).toBeInTheDocument();
  expect(within(poster).getByText('LEADING ARTIST')).toBeInTheDocument();
  expect(within(poster).getByText('40.0%')).toBeInTheDocument();
  expect(
    within(poster).getByText('20 of 50 counted listens'),
  ).toBeInTheDocument();
  // Four next leaders, tied ranks shared, the sixth left off.
  expect(within(poster).getAllByText('02')).toHaveLength(2);
  expect(within(poster).getByText('EPSILON')).toBeInTheDocument();
  expect(within(poster).queryByText('ZETA')).not.toBeInTheDocument();
  expect(within(poster).getByText('Song one')).toBeInTheDocument();
  expect(within(poster).getByText('Unknown artist')).toBeInTheDocument();
  expect(within(poster).getByText('1.5 h')).toBeInTheDocument();
  expect(within(poster).getByText('every listen measured')).toBeInTheDocument();
  expect(within(poster).getByText('MUSIC STATS')).toBeInTheDocument();
  expect(within(poster).queryByText('PARTIAL MONTH')).not.toBeInTheDocument();
  expect(poster).toHaveAccessibleDescription(
    /Leading artist: ALPHA, 40\.0% — 20 of 50 counted listens\..*Measured time: 1\.5 h/,
  );
  expect(container.querySelector('image')).toHaveAttribute(
    'href',
    'https://i.scdn.co/image/alpha',
  );
});

it('says Unknown when nothing is measured and never shows zero time', () => {
  card(month({ measured_events: 0, measured_ms: 0 }));
  const poster = screen.getByRole('img');
  expect(within(poster).getByText('Unknown')).toBeInTheDocument();
  expect(
    within(poster).getByText('no listen has a measured time'),
  ).toBeInTheDocument();
  expect(within(poster).queryByText(/^0 (h|min)$/)).not.toBeInTheDocument();
  expect(poster).toHaveAccessibleDescription(/Measured time: Unknown/);
  expect(
    cardMeasured(month({ measured_events: 30, measured_ms: 1500000 })),
  ).toEqual({ value: '25 min', note: 'measured on 30 of 50 listens' });
});

it('marks partial and low-evidence months the way the tile and detail do', () => {
  card(month({ partial: true, supported: false }));
  expect(screen.getByText('PARTIAL MONTH')).toBeInTheDocument();
  expect(
    screen.getByText(
      'Partial month: the selection or archive starts or ends inside it.',
    ),
  ).toBeInTheDocument();
  expect(screen.getByRole('img')).toHaveAccessibleDescription(/Partial month/);
  cleanup();
  card(month({ supported: false, events: 12 }));
  expect(screen.getByText('FEW LISTENS')).toBeInTheDocument();
  expect(
    screen.getByText(
      'Fewer than 40 listens on 7 days: shares can swing on a few plays.',
    ),
  ).toBeInTheDocument();
  expect(cardEvidence(month())).toBeNull();
});

it('names a joint leader and survives a month without artist or song names', () => {
  card(month({ leaders: [leader('alpha', 20, 0.4), leader('beta', 20, 0.4)] }));
  expect(screen.getByText('JOINT LEADING ARTIST')).toBeInTheDocument();
  expect(screen.getByText('01')).toBeInTheDocument();
  cleanup();
  const { container } = card(month({ leaders: [], songs: [] }));
  // The large name wraps onto two lines.
  expect(screen.getByText('Unknown').parentElement).toHaveTextContent(
    'Unknownartist',
  );
  expect(screen.getByText('No artist names recorded')).toBeInTheDocument();
  expect(screen.getByText('No song names recorded')).toBeInTheDocument();
  expect(container.querySelector('image')).toBeNull();
  expect(screen.queryByText(/%$/)).not.toBeInTheDocument();
});

it('offers the four palettes and recolors the card', async () => {
  const user = userEvent.setup();
  card(month());
  const select = screen.getByLabelText('February 2025 card palette');
  expect(
    within(select)
      .getAllByRole('option')
      .map((option) => option.textContent),
  ).toEqual(['Lavender', 'Lime', 'Peach', 'Sky blue']);
  await user.selectOptions(select, 'Sky blue');
  expect(screen.getByText('MY MONTH IN MUSIC')).toHaveAttribute(
    'fill',
    '#a9dce9',
  );
  await user.selectOptions(select, 'Peach');
  expect(screen.getByText('40.0%')).toHaveAttribute('fill', '#ffbd97');
});

it('falls back to the record sleeve when the artwork is missing or broken', () => {
  const { container } = card(month(), false);
  expect(container.querySelector('image')).toBeNull();
  expect(container.querySelectorAll('circle').length).toBeGreaterThan(4);
  cleanup();
  const broken = card(month());
  // The browser reports load failures; user-event has no equivalent.
  fireEvent.error(broken.container.querySelector('image')!);
  expect(broken.container.querySelector('image')).toBeNull();
  expect(download()).toBeEnabled();
});

it('exports a 1080 × 1350 PNG named after the month', async () => {
  const user = userEvent.setup();
  const png = vi
    .spyOn(exporter, 'favoritePng')
    .mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
  const names = stubDownload();
  card(month());
  await user.click(download());
  expect(await screen.findByText('Card saved. Ready to share.')).toHaveRole(
    'status',
  );
  expect(png).toHaveBeenCalledExactlyOnceWith(expect.any(SVGSVGElement), {
    width: 1080,
    height: 1350,
  });
  expect(names).toEqual(['music-stats-month-2025-02.png']);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('saves with the record sleeve when the image host refuses the download', async () => {
  const user = userEvent.setup();
  const png = vi
    .spyOn(exporter, 'favoritePng')
    .mockRejectedValueOnce(
      new Error('The artwork could not be downloaded. Please try again.'),
    )
    .mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
  const names = stubDownload();
  const { container } = card(month());
  await user.click(download());
  expect(
    await screen.findByText(/saved with the record sleeve/),
  ).toBeInTheDocument();
  expect(png).toHaveBeenCalledTimes(2);
  const retried = png.mock.calls[1][0];
  expect(retried.querySelector('image')).toBeNull();
  expect(retried.querySelectorAll('circle').length).toBeGreaterThan(4);
  expect(names).toHaveLength(1);
  // The on-screen card keeps its artwork.
  expect(container.querySelector('image')).not.toBeNull();
});

it('explains a real artwork refusal through the shared exporter', async () => {
  const user = userEvent.setup();
  // The host answers 503 and the sleeve-only retry cannot rasterize in jsdom.
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response('', { status: 503 })),
  );
  card(month());
  await user.click(download());
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'This browser could not export the card.',
  );
  expect(fetch).toHaveBeenCalledWith(
    'https://i.scdn.co/image/alpha',
    expect.objectContaining({ credentials: 'omit' }),
  );
  expect(download()).toBeEnabled();
});

it('shows an accessible error and restores the button when the browser cannot export', async () => {
  const user = userEvent.setup();
  vi.spyOn(exporter, 'favoritePng').mockRejectedValue(
    new Error('Image export is unavailable in this browser.'),
  );
  card(month());
  await user.click(download());
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Image export is unavailable in this browser.',
  );
  expect(download()).toBeEnabled();
  cleanup();
  // An unexpected failure is explained in plain words, not as a script error.
  vi.spyOn(exporter, 'favoritePng').mockRejectedValue(
    new TypeError('x is not a function'),
  );
  card(month(), false);
  await user.click(download());
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'This browser could not export the card.',
  );
});

it('opens from the month detail on demand, after Home has loaded without it', async () => {
  const user = userEvent.setup();
  const timeline: HomeTimeline = {
    revision: '1:1',
    period: { from: null, to: null },
    from: '2025-02-01',
    to: '2025-02-28',
    truncated: false,
    summary: {
      events: 0,
      measured_ms: 0,
      measured_events: 0,
      active_days: 0,
      months: 0,
      leaders: [],
      songs: [],
      albums: [],
    },
    months: [month()],
    media,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => homeReply(url, { timeline })),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Home
        query="range=all&timezone=UTC"
        timezone="UTC"
        onPlayStory={vi.fn()}
      />
    </QueryClientProvider>,
  );
  await user.click(
    await screen.findByRole('button', { name: /^February 2025/ }),
  );
  const detail = screen.getByRole('region', { name: 'February 2025' });
  const open = within(detail).getByRole('button', { name: 'Save card' });
  expect(open).toHaveAttribute('aria-expanded', 'false');
  expect(
    screen.queryByRole('region', { name: 'Share card for February 2025' }),
  ).not.toBeInTheDocument();
  await user.click(open);
  const share = await screen.findByRole('region', {
    name: 'Share card for February 2025',
  });
  expect(open).toHaveAttribute('aria-expanded', 'true');
  expect(within(share).getByText('40.0%')).toBeInTheDocument();
  expect(
    within(share).getByText('Portrait PNG · 1080 × 1350'),
  ).toBeInTheDocument();
  await user.click(open);
  expect(
    screen.queryByRole('region', { name: 'Share card for February 2025' }),
  ).not.toBeInTheDocument();
});
