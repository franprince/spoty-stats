import { afterEach, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { navigation } from '../../src/navigation';
import { SectionRail } from '../../src/components/SectionRail';
import { defaultCoverage, emptySpoken, mountApp } from './fixtures/app-harness';
import { singleYearCoverage } from './fixtures/explore';
import { renderWithQuery } from './fixtures/query-harness';
import { report } from './fixtures/report';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, '', '/');
});

it('renders Favorites rail scope cues with accessible descriptions and leaves period-following items unlabeled', () => {
  const favorites = navigation.find((item) => item.id === 'favorites')!;
  renderWithQuery(
    <SectionRail destination={favorites} section="top" onSelect={vi.fn()} />,
  );

  const rail = screen.getByRole('navigation', { name: 'Favorites sections' });
  const links = within(rail).getAllByRole('link');
  expect(
    links.map((link) => link.getAttribute('aria-label') ?? link.textContent),
  ).toEqual([
    'Top lists',
    'On repeat',
    'Soundtrack video',
    'Weekly favorites',
    'Podcasts & audiobooks',
  ]);

  const videoLink = within(rail).getByRole('link', {
    name: 'Soundtrack video',
  });
  expect(videoLink).toHaveAttribute('aria-label', 'Soundtrack video');
  expect(videoLink).toHaveAccessibleDescription('Own dates');
  expect(videoLink.querySelector('.app-section-scope')).toHaveTextContent(
    'Own dates',
  );

  const spokenLink = within(rail).getByRole('link', {
    name: 'Podcasts & audiobooks',
  });
  expect(spokenLink).toHaveAttribute('aria-label', 'Podcasts & audiobooks');
  expect(spokenLink).toHaveAccessibleDescription('Spoken only');
  expect(spokenLink.querySelector('.app-section-scope')).toHaveTextContent(
    'Spoken only',
  );

  for (const name of ['Top lists', 'On repeat', 'Weekly favorites']) {
    const link = within(rail).getByRole('link', { name });
    expect(link).not.toHaveAttribute('aria-describedby');
    expect(link.querySelector('.app-section-scope')).toBeNull();
  }
});

it('renders Your data rail Full archive cue only on Coverage calendar and never on settings sections', () => {
  const data = navigation.find((item) => item.id === 'data')!;
  renderWithQuery(
    <SectionRail destination={data} section="import" onSelect={vi.fn()} />,
  );

  const rail = screen.getByRole('navigation', { name: 'Your data sections' });
  const coverageLink = within(rail).getByRole('link', {
    name: 'Coverage calendar',
  });
  expect(coverageLink).toHaveAttribute('aria-label', 'Coverage calendar');
  expect(coverageLink).toHaveAccessibleDescription('Full archive');
  expect(coverageLink.querySelector('.app-section-scope')).toHaveTextContent(
    'Full archive',
  );

  for (const name of [
    'Import & backup',
    'Activity',
    'Library',
    'Connections & artwork',
    'Access & security',
  ]) {
    const link = within(rail).getByRole('link', { name });
    expect(link).not.toHaveAttribute('aria-describedby');
    expect(link.querySelector('.app-section-scope')).toBeNull();
  }
});

it('renders no rail scope cues on uniform destinations such as Moments', () => {
  const moments = navigation.find((item) => item.id === 'moments')!;
  renderWithQuery(
    <SectionRail
      destination={moments}
      section="on-this-day"
      onSelect={vi.fn()}
    />,
  );

  const rail = screen.getByRole('navigation', { name: 'Moments sections' });
  expect(rail.querySelectorAll('.app-section-scope')).toHaveLength(0);
  for (const link of within(rail).getAllByRole('link')) {
    expect(link).not.toHaveAttribute('aria-describedby');
  }
});

it('renders coverage banner scope cues across Favorites views', async () => {
  const user = userEvent.setup();
  mountApp({
    path: '/?tab=favorites&section=video',
    responder: (url) => {
      if (url === '/api/archive') return { coverage: defaultCoverage };
      if (url.startsWith('/api/soundtrack/jobs')) return { jobs: [] };
      if (url.startsWith('/api/soundtrack'))
        return {
          from: '2024-01-01',
          to: '2026-06-15',
          revision: 3,
          genres: [],
          artists: [],
        };
      if (url.startsWith('/api/spoken')) return emptySpoken;
      if (url.startsWith('/api/report')) return report;
      if (url.startsWith('/api/rankings'))
        return { kind: 'tracks', total: 0, offset: 0, limit: 50, items: [] };
      return {};
    },
  });

  await waitFor(() =>
    expect(
      document.querySelector('.coverage-banner .coverage-banner-scope'),
    ).toHaveTextContent('Own dates'),
  );
  expect(
    screen.queryByRole('button', { name: /^(Period and )?Filters:/i }),
  ).toBeNull();

  await user.click(screen.getByRole('link', { name: 'Podcasts & audiobooks' }));
  await waitFor(() =>
    expect(
      document.querySelector('.coverage-banner .coverage-banner-scope'),
    ).toHaveTextContent('Follows header period · Spoken only'),
  );

  await user.click(screen.getByRole('link', { name: 'Top lists' }));
  await waitFor(() =>
    expect(
      document.querySelector('.coverage-banner .coverage-banner-scope'),
    ).toHaveTextContent('Follows header period'),
  );
});

it('renders coverage banner scope cues on Your data analytics views but omits them on settings and uniform Moments', async () => {
  const user = userEvent.setup();
  mountApp({
    path: '/?tab=data&section=coverage',
    responder: (url) => {
      if (url === '/api/archive') return { coverage: defaultCoverage };
      if (url.startsWith('/api/explore/coverage')) return singleYearCoverage();
      if (url.startsWith('/api/events'))
        return { total: 0, offset: 0, limit: 50, items: [] };
      if (url.startsWith('/api/imports')) return { total: 0, imports: [] };
      if (url.startsWith('/api/moments/on-this-day'))
        return {
          date: '06-15',
          years: [],
          timezone: 'UTC',
        };
      return {};
    },
  });

  await waitFor(() =>
    expect(
      document.querySelector('.coverage-banner .coverage-banner-scope'),
    ).toHaveTextContent('Full archive'),
  );

  // Settings view has no analytics filter scope and should not render a scope banner.
  await user.click(screen.getByRole('link', { name: 'Import & backup' }));
  await screen.findByRole('heading', { name: 'Add your listening history' });
  expect(document.querySelector('.coverage-banner-scope')).toBeNull();

  // Activity follows the header period without a coverage banner, so no standalone scope-only banner renders.
  await user.click(screen.getByRole('link', { name: 'Activity' }));
  await waitFor(() =>
    expect(screen.getByRole('link', { name: 'Activity' })).toHaveAttribute(
      'aria-current',
      'page',
    ),
  );
  expect(document.querySelector('.coverage-banner')).toBeNull();
  expect(document.querySelector('.coverage-banner-scope')).toBeNull();

  // Uniform destination Moments renders no rail or banner scope cues.
  await user.click(screen.getByRole('link', { name: 'Moments' }));
  await waitFor(() =>
    expect(
      screen.getByRole('navigation', { name: 'Moments sections' }),
    ).toBeInTheDocument(),
  );
  expect(document.querySelector('.coverage-banner-scope')).toBeNull();
  expect(document.querySelectorAll('.app-section-scope')).toHaveLength(0);
});

it('omits standalone scope-only banner on Explore Stories while keeping coverage banner scope cues on other Explore views', async () => {
  const user = userEvent.setup();
  mountApp({
    path: '/?tab=explore&section=stories',
    responder: (url) => {
      if (url === '/api/archive') return { coverage: defaultCoverage };
      if (url.startsWith('/api/stories'))
        return {
          period: { from: '2024-01-01', to: '2026-06-15' },
          months: [],
          chapters: [],
        };
      if (url.startsWith('/api/chapters')) return { chapters: [] };
      return {};
    },
  });

  await waitFor(() =>
    expect(screen.getByRole('link', { name: 'Stories' })).toHaveAttribute(
      'aria-current',
      'page',
    ),
  );
  expect(document.querySelector('.coverage-banner')).toBeNull();
  expect(document.querySelector('.coverage-banner-scope')).toBeNull();

  // Other Explore views with coverageBanner: true still show their inline scope cue.
  await user.click(screen.getByRole('link', { name: 'Life chapters' }));
  await waitFor(() =>
    expect(
      document.querySelector('.coverage-banner .coverage-banner-scope'),
    ).toHaveTextContent('Follows header period'),
  );
});
