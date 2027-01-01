import '@testing-library/jest-dom/vitest';
import { StrictMode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import App from '../../src/App';
import { Home } from '../../src/components/home/Home';
import { renderHome, renderPublicHome } from '../../src/entry-server';
import {
  createQueryClient,
  type HomeBootstrap,
} from '../../src/home-bootstrap';
import { homeReply, oneMonthTimeline } from './fixtures/home-panels';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const timezone = 'America/Argentina/Buenos_Aires';
const initial: HomeBootstrap = {
  timezone,
  session: {
    authenticated: true,
    password_required: true,
    preferences: { timezone },
    passkeys: {
      enabled: false,
      available: false,
      rp_id: 'localhost',
      reason: null,
    },
  },
  revision: {
    revision: 1,
    catalog_revision: 1,
    instance: 'test',
    version: 'test',
    day: '2026-01-01',
  },
  timeline: {
    ...oneMonthTimeline,
    summary: {
      ...oneMonthTimeline.summary,
      events: 1234,
      months: 1,
      leaders: [
        {
          key: 'artist',
          name: 'Archive Artist',
          events: 1234,
          measured_ms: 0,
          share: 1,
          time_share: 0,
        },
      ],
    },
  },
};

it('renders the deck before JavaScript and hydrates it without a session or timeline fetch', async () => {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(url);
    if (url.startsWith('/api/analytics/revision'))
      return Response.json(initial.revision);
    return homeReply(url);
  });
  const container = document.body.appendChild(document.createElement('div'));
  container.innerHTML = renderHome(initial);
  const deck = container.querySelector('.home-deck');
  expect(deck?.textContent).toContain('Archive Artist');
  expect(deck?.textContent).toContain('1,234');
  localStorage.setItem('spotystats-theme', 'light');
  const client = createQueryClient(initial);
  const onRecoverableError = vi.fn();
  const view = render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <App initialHome={Home} initialTimezone={timezone} />
      </QueryClientProvider>
    </StrictMode>,
    { container, hydrate: true, onRecoverableError },
  );
  await waitFor(() =>
    expect(calls.some((url) => url.startsWith('/api/chapters'))).toBe(true),
  );
  expect(container.querySelector('.home-deck')).toBe(deck);
  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(calls.some((url) => /^\/api\/(session|home-timeline)/.test(url))).toBe(
    false,
  );
  expect(document.documentElement.dataset.theme).toBe('light');
  view.unmount();
  client.clear();
});

it('server-renders the month in ?month= and hydrates it without a mismatch', async () => {
  history.replaceState(null, '', '/?tab=home&month=2025-02');
  try {
    // Render as the server does: with no window to read the URL from.
    vi.stubGlobal('window', undefined);
    const markup = renderHome({ ...initial, month: '2025-02' });
    vi.unstubAllGlobals();
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(url);
      if (url.startsWith('/api/analytics/revision'))
        return Response.json(initial.revision);
      return homeReply(url);
    });
    const container = document.body.appendChild(document.createElement('div'));
    container.innerHTML = markup;
    const deck = container.querySelector('.home-deck');
    expect(deck).toHaveAttribute('data-view', 'month');
    const client = createQueryClient(initial);
    const onRecoverableError = vi.fn();
    const onCaughtError = vi.fn();
    const error = vi.spyOn(console, 'error');
    const view = render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <App initialHome={Home} initialTimezone={timezone} />
        </QueryClientProvider>
      </StrictMode>,
      { container, hydrate: true, onRecoverableError, onCaughtError },
    );
    await waitFor(() =>
      expect(calls.some((url) => url.startsWith('/api/chapters'))).toBe(true),
    );
    // The server's deck is kept: hydration matched instead of re-rendering.
    expect(container.querySelector('.home-deck')).toBe(deck);
    expect(deck).toHaveAttribute('data-view', 'month');
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(onCaughtError).not.toHaveBeenCalled();
    expect(
      error.mock.calls.filter((args) => /hydrat|#418/i.test(String(args[0]))),
    ).toEqual([]);
    expect(window.location.search).toBe('?tab=home&month=2025-02');
    view.unmount();
    client.clear();
  } finally {
    history.replaceState(null, '', '/');
  }
});

it('hydrates a filtered Home link with the server defaults, then applies its filters', async () => {
  // The server leaves filtered links to the browser; a page that still
  // arrives server-rendered must not read the link's filters while hydrating.
  history.replaceState(null, '', '/?tab=home&range=28d');
  try {
    vi.stubGlobal('window', undefined);
    const markup = renderHome(initial);
    vi.unstubAllGlobals();
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(url);
      if (url.startsWith('/api/analytics/revision'))
        return Response.json(initial.revision);
      return homeReply(url);
    });
    const container = document.body.appendChild(document.createElement('div'));
    container.innerHTML = markup;
    const client = createQueryClient(initial);
    const onRecoverableError = vi.fn();
    const onCaughtError = vi.fn();
    const error = vi.spyOn(console, 'error');
    const view = render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <App initialHome={Home} initialTimezone={timezone} />
        </QueryClientProvider>
      </StrictMode>,
      { container, hydrate: true, onRecoverableError, onCaughtError },
    );
    // After hydration the link's period is asked for.
    await waitFor(() =>
      expect(
        calls.some(
          (url) =>
            url.startsWith('/api/home-timeline') && url.includes('range=28d'),
        ),
      ).toBe(true),
    );
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(onCaughtError).not.toHaveBeenCalled();
    expect(
      error.mock.calls.filter((args) => /hydrat|#418/i.test(String(args[0]))),
    ).toEqual([]);
    expect(window.location.search).toBe('?tab=home&range=28d');
    view.unmount();
    client.clear();
  } finally {
    history.replaceState(null, '', '/');
  }
});

it('refreshes a server snapshot if the very first revision check has moved', async () => {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(url);
    if (url.startsWith('/api/analytics/revision'))
      return Response.json({ ...initial.revision, catalog_revision: 2 });
    return homeReply(url);
  });
  const client = createQueryClient(initial);
  const view = render(
    <QueryClientProvider client={client}>
      <App initialHome={Home} initialTimezone={timezone} />
    </QueryClientProvider>,
  );
  await waitFor(() =>
    expect(
      calls.filter((url) => url.startsWith('/api/home-timeline')),
    ).toHaveLength(1),
  );
  view.unmount();
  client.clear();
});

it('renders the public copy as the deck without the owner’s shell or any name button', () => {
  const without = <T extends object, K extends keyof T>(
    from: T,
    ...keys: K[]
  ) =>
    Object.fromEntries(
      Object.entries(from).filter(([key]) => !keys.includes(key as K)),
    ) as Omit<T, K>;
  const rest = without(initial, 'session', 'revision');
  const timeline = without(initial.timeline, 'revision');
  const html = renderPublicHome({
    ...rest,
    built_at: '2026-12-15T06:30:00.000Z',
    timeline,
    frames: { frames: {} },
  });
  expect(html).toContain('Archive Artist');
  expect(html).not.toContain('<nav');
  expect(html).not.toContain('name-button"');
  expect(html).not.toContain('/api/');
});

it('keeps the SSR month view mounted without a loading skeleton on a revision-triggered refetch', async () => {
  history.replaceState(null, '', '/?tab=home&month=2025-02');
  try {
    const monthBootstrap: HomeBootstrap = {
      ...initial,
      month: '2025-02',
      timeline: {
        ...initial.timeline,
        view: 'overview',
        detail_month: '2025-02',
        months: [
          {
            ...initial.timeline.months[0],
            leaders: [
              {
                key: 'artist',
                name: 'Archive Artist',
                events: 50,
                measured_ms: 3600000,
                share: 1,
                time_share: 1,
              },
            ],
            songs: [
              {
                key: 'song-1',
                name: 'February Track',
                artist: 'Archive Artist',
                events: 15,
                measured_ms: 1800000,
              },
            ],
          },
        ],
      },
    };
    const strippedOverview = {
      ...monthBootstrap.timeline,
      detail_month: undefined,
      months: monthBootstrap.timeline.months.map((m) => ({
        ...m,
        songs: [],
        albums: [],
      })),
    };

    vi.stubGlobal('window', undefined);
    const markup = renderHome(monthBootstrap);
    vi.unstubAllGlobals();

    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(url);
      if (url.startsWith('/api/analytics/revision'))
        return Response.json({
          ...monthBootstrap.revision,
          catalog_revision: 2,
        });
      if (url.startsWith('/api/home-timeline')) {
        const params = new URL(url, 'http://localhost').searchParams;
        const timelineBody =
          params.get('view') === 'overview' && params.get('month') === '2025-02'
            ? monthBootstrap.timeline
            : strippedOverview;
        return homeReply(url, { timeline: timelineBody });
      }
      return homeReply(url);
    });

    const container = document.body.appendChild(document.createElement('div'));
    container.innerHTML = markup;
    const deck = container.querySelector('.home-deck');
    expect(deck).toHaveAttribute('data-view', 'month');
    expect(container.textContent).toContain('February Track');

    let sawLoadingSkeleton = false;
    const observer = new MutationObserver(() => {
      if (
        container.textContent?.includes('Gathering February 2025') ||
        container.querySelector('.query-feedback')
      ) {
        sawLoadingSkeleton = true;
      }
    });
    observer.observe(container, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    const client = createQueryClient(monthBootstrap);
    const view = render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <App initialHome={Home} initialTimezone={timezone} />
        </QueryClientProvider>
      </StrictMode>,
      { container, hydrate: true },
    );

    await waitFor(() =>
      expect(
        calls.filter((url) => url.startsWith('/api/home-timeline')),
      ).toHaveLength(1),
    );
    const [timelineUrl] = calls.filter((url) =>
      url.startsWith('/api/home-timeline'),
    );
    const params = new URL(timelineUrl, 'http://localhost').searchParams;
    expect(params.get('view')).toBe('overview');
    expect(params.get('month')).toBe('2025-02');
    expect(calls.filter((url) => url.includes('view=month'))).toHaveLength(0);
    expect(container.querySelector('.home-deck')).toBe(deck);
    expect(deck).toHaveAttribute('data-view', 'month');
    expect(container.textContent).toContain('February Track');
    expect(sawLoadingSkeleton).toBe(false);

    observer.disconnect();
    view.unmount();
    client.clear();
  } finally {
    history.replaceState(null, '', '/');
  }
});
