// tests/ui/period-chapters.test.tsx
import { afterEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import {
  PeriodControl,
  periodSummary,
} from '../../src/components/filters/PeriodControl';
import { PeriodPicker } from '../../src/components/filters/PeriodPicker';
import {
  orderPeriodChapters,
  selectedChapter,
} from '../../src/components/filters/period-chapters';
import type { ParsedChapter } from '../../src/shared/chapters';
import type { Filters } from '../../src/shared/types';
import { mountApp } from './fixtures/app-harness';
import { emptyTimeline } from './fixtures/home-timeline';
import { report } from './fixtures/report';

const base: Filters = {
  timezone: 'UTC',
  range: 'all',
  anchor: 'latest',
  from: '',
  to: '',
  content: 'music',
  minimum_ms: 0,
};

const archive = {
  day: '2026-11-18',
  first_day: '2018-01-01',
  last_day: '2026-11-17',
};

const revision = {
  revision: 1,
  catalog_revision: 0,
  instance: 'test',
  version: 'test',
  ...archive,
};

const chapters: ParsedChapter[] = [
  {
    id: 'college',
    title: 'College',
    note: '',
    from_day: '2019-09-01',
    to_day: '2023-05-31',
  },
  {
    id: 'grad',
    title: 'Grad school',
    note: 'Late-night study playlists',
    from_day: '2023-09-01',
    to_day: '2025-05-31',
  },
  {
    id: 'gap',
    title: 'Gap year',
    note: '',
    from_day: '2022-01-01',
    to_day: '2022-12-31',
  },
];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
});

it('orders chapters newest first by from_day and matches only active custom spans', () => {
  expect(orderPeriodChapters(chapters).map((c) => c.id)).toEqual([
    'grad',
    'gap',
    'college',
  ]);
  expect(
    selectedChapter(
      { range: 'custom', from: '2023-09-01', to: '2025-05-31' },
      chapters,
    )?.title,
  ).toBe('Grad school');
  expect(
    selectedChapter(
      { range: 'all', from: '2023-09-01', to: '2025-05-31' },
      chapters,
    ),
  ).toBeNull();
  expect(
    selectedChapter(
      { range: 'custom', from: '2023-09-01', to: '2025-05-30' },
      chapters,
    ),
  ).toBeNull();
});

it('names matching saved chapters in periodSummary before falling back to calendar years or ISO spans', () => {
  expect(
    periodSummary(
      { ...base, range: 'custom', from: '2023-09-01', to: '2025-05-31' },
      undefined,
      chapters,
    ),
  ).toBe('Grad school · Music');
  expect(
    periodSummary(
      { ...base, range: 'custom', from: '2022-01-01', to: '2022-12-31' },
      undefined,
      chapters,
    ),
  ).toBe('Gap year · Music');
  expect(
    periodSummary(
      { ...base, range: 'custom', from: '2024-01-01', to: '2024-12-31' },
      undefined,
      chapters,
    ),
  ).toBe('2024 · Music');
  expect(
    periodSummary(
      { ...base, range: 'custom', from: '2024-02-01', to: '2024-04-30' },
      undefined,
      chapters,
    ),
  ).toBe('2024-02-01 – 2024-04-30 · Music');
});

it('omits the Chapter select when no saved chapters exist', () => {
  render(<PeriodPicker filters={base} update={vi.fn()} archive={archive} />);
  expect(
    screen.queryByRole('combobox', { name: 'Chapter' }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('combobox', { name: 'Calendar year' }),
  ).toBeInTheDocument();
});

it('renders chapters newest first, commits via onApplyCustom, clears draft, and closes popover', async () => {
  const user = userEvent.setup();
  const update = vi.fn();
  const onApplyCustom = vi.fn();
  const onClose = vi.fn();
  render(
    <PeriodPicker
      filters={base}
      update={update}
      archive={archive}
      chapters={chapters}
      onApplyCustom={onApplyCustom}
      onClose={onClose}
    />,
  );

  // Open a custom date draft first to verify selecting a chapter clears it.
  await user.click(screen.getByRole('button', { name: 'Custom dates' }));
  expect(screen.getByLabelText('From')).toBeInTheDocument();

  const chapterSelect = screen.getByRole('combobox', { name: 'Chapter' });
  expect(
    within(chapterSelect)
      .getAllByRole('option')
      .map((option) => option.textContent),
  ).toEqual(['Chapter', 'Grad school', 'Gap year', 'College']);

  await user.selectOptions(chapterSelect, 'grad');
  expect(onApplyCustom).toHaveBeenCalledTimes(1);
  expect(onApplyCustom).toHaveBeenCalledWith('2023-09-01', '2025-05-31');
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(update).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('From')).not.toBeInTheDocument();
});

it('highlights the active chapter, keeps Custom dates collapsed, and restores the chapter on Cancel', async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  const chapterFilters: Filters = {
    ...base,
    range: 'custom',
    from: '2023-09-01',
    to: '2025-05-31',
  };
  render(
    <PeriodControl
      filters={chapterFilters}
      defaultTimezone="UTC"
      update={vi.fn()}
      archive={archive}
      chapters={chapters}
      open
      onOpenChange={onClose}
    />,
  );

  expect(
    screen.getByRole('button', { name: /^Period and filters:/ }),
  ).toHaveTextContent('Grad school · Music');

  const chapterSelect = screen.getByRole('combobox', { name: 'Chapter' });
  expect(chapterSelect).toHaveDisplayValue('Grad school');
  expect(chapterSelect).toHaveClass('is-chosen');
  expect(
    screen.getByRole('combobox', { name: 'Calendar year' }),
  ).toHaveDisplayValue('Year');
  expect(screen.queryByLabelText('From')).not.toBeInTheDocument();

  for (const label of [
    'All history',
    'Last 12 months',
    '6 months',
    '28 days',
    'Custom dates',
  ]) {
    expect(screen.getByRole('button', { name: label })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  }

  // Opening Custom dates and clicking Cancel restores the chapter without closing the popover.
  await user.click(screen.getByRole('button', { name: 'Custom dates' }));
  expect(screen.getByLabelText('From')).toHaveValue('2023-09-01');
  expect(screen.getByLabelText('Through')).toHaveValue('2025-05-31');
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('From')).not.toBeInTheDocument();
  expect(chapterSelect).toHaveDisplayValue('Grad school');
});

it('loads chapters in App, updates the URL on chapter selection, and degrades gracefully when /api/chapters fails', async () => {
  const user = userEvent.setup();
  const { calls } = mountApp({
    path: '/?tab=favorites&section=top',
    session: { authenticated: true },
    revision,
    responder: (url) => {
      if (url === '/api/chapters') return { chapters };
      if (url.startsWith('/api/home-timeline')) return emptyTimeline;
      return report;
    },
  });

  const toggle = await screen.findByRole('button', {
    name: /^Period and filters:/,
  });
  await user.click(toggle);
  const chapterSelect = await screen.findByRole('combobox', {
    name: 'Chapter',
  });
  await user.selectOptions(chapterSelect, 'grad');

  expect(toggle).toHaveTextContent('Grad school · Music');
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(window.location.search).toBe(
    '?tab=favorites&section=top&kind=tracks&range=custom&from=2023-09-01&to=2025-05-31',
  );
  await waitFor(() =>
    expect(
      calls.some(
        (url) =>
          url.startsWith('/api/rankings?') &&
          url.includes('range=custom') &&
          url.includes('from=2023-09-01') &&
          url.includes('to=2025-05-31'),
      ),
    ).toBe(true),
  );

  // Degrade gracefully when /api/chapters fails.
  cleanup();
  vi.unstubAllGlobals();
  mountApp({
    path: '/?tab=favorites&section=top',
    session: { authenticated: true },
    revision,
    responder: (url) => {
      if (url === '/api/chapters')
        return new Response(JSON.stringify({ error: 'unavailable' }), {
          status: 500,
        });
      return report;
    },
  });

  const fallbackToggle = await screen.findByRole('button', {
    name: /^Period and filters:/,
  });
  await user.click(fallbackToggle);
  expect(
    screen.queryByRole('combobox', { name: 'Chapter' }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('combobox', { name: 'Calendar year' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Custom dates' }),
  ).toBeInTheDocument();
});

it('applies a chapter from Life chapters Liner and navigates to Favorites > Top lists', async () => {
  const user = userEvent.setup();
  sessionStorage.setItem('spotystats-moment:explore-discography', '1');
  const stories = {
    from: '2023-09-01',
    to: '2025-05-31',
    months: [
      {
        month: '2023-09',
        events: 40,
        measured_ms: 3600000,
        leaders: [
          {
            key: 'alpha',
            name: 'Alpha',
            events: 25,
            measured_ms: 2400000,
            share: 0.625,
            time_share: 0.66,
          },
        ],
      },
    ],
    turning_points: [],
    era_names: [],
    media: {},
  };

  mountApp({
    path: '/?tab=explore&section=chapters',
    session: { authenticated: true },
    revision,
    responder: (url) => {
      if (url === '/api/chapters') return { chapters: [chapters[1]] };
      if (url.startsWith('/api/listening-stories')) return stories;
      if (url.startsWith('/api/chapter-summary'))
        return {
          summary: { events: 40, measured_ms: 3600000 },
          artists: [{ key: 'alpha', name: 'Alpha' }],
        };
      return report;
    },
  });

  const filterBtn = await screen.findByRole('button', {
    name: 'Filter views by chapter',
  });
  const replaceSpy = vi.spyOn(window.history, 'replaceState');
  const pushSpy = vi.spyOn(window.history, 'pushState');
  await user.click(filterBtn);

  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=favorites&section=top&range=custom&from=2023-09-01&to=2025-05-31',
    ),
  );
  expect(replaceSpy).not.toHaveBeenCalled();
  expect(pushSpy).toHaveBeenCalledTimes(1);
  const toggle = await screen.findByRole('button', {
    name: /^Period and filters:/,
  });
  expect(toggle).toHaveTextContent('Grad school · Music');

  window.history.back();
  await waitFor(() =>
    expect(window.location.search).toBe('?tab=explore&section=chapters'),
  );
  expect(
    await screen.findByRole('button', { name: 'Filter views by chapter' }),
  ).toBeInTheDocument();

  replaceSpy.mockRestore();
  pushSpy.mockRestore();
});

it('preserves prior chapter and filter query params on Back after filtering from Life chapters', async () => {
  const user = userEvent.setup();
  sessionStorage.setItem('spotystats-moment:explore-discography', '1');
  const stories = {
    from: '2023-09-01',
    to: '2025-05-31',
    months: [
      {
        month: '2023-09',
        events: 40,
        measured_ms: 3600000,
        leaders: [
          {
            key: 'alpha',
            name: 'Alpha',
            events: 25,
            measured_ms: 2400000,
            share: 0.625,
            time_share: 0.66,
          },
        ],
      },
    ],
    turning_points: [],
    era_names: [],
    media: {},
  };

  mountApp({
    path: '/?tab=explore&section=chapters&chapter=chapter%3Agrad&range=6m&content=podcast&minimum_ms=30000',
    session: { authenticated: true },
    revision,
    responder: (url) => {
      if (url === '/api/chapters')
        return { chapters: [chapters[0], chapters[1]] };
      if (url.startsWith('/api/listening-stories')) return stories;
      if (url.startsWith('/api/chapter-summary'))
        return {
          summary: { events: 40, measured_ms: 3600000 },
          artists: [{ key: 'alpha', name: 'Alpha' }],
        };
      return report;
    },
  });

  const filterBtn = await screen.findByRole('button', {
    name: 'Filter views by chapter',
  });
  const replaceSpy = vi.spyOn(window.history, 'replaceState');
  const pushSpy = vi.spyOn(window.history, 'pushState');
  await user.click(filterBtn);

  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=favorites&section=top&range=custom&from=2023-09-01&to=2025-05-31&content=podcast&minimum_ms=30000',
    ),
  );
  expect(replaceSpy).not.toHaveBeenCalled();
  expect(pushSpy).toHaveBeenCalledTimes(1);

  window.history.back();
  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=explore&section=chapters&chapter=chapter%3Agrad&range=6m&content=podcast&minimum_ms=30000',
    ),
  );
  expect(
    await screen.findByRole('button', { name: 'Filter views by chapter' }),
  ).toBeInTheDocument();

  // Confirm internal filter state was restored by navigating to Favorites via nav.
  await user.click(screen.getByRole('link', { name: 'Favorites' }));
  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=favorites&section=top&range=6m&content=podcast&minimum_ms=30000',
    ),
  );

  replaceSpy.mockRestore();
  pushSpy.mockRestore();
});

it('ignores invalid calendar chapter dates when filtering from Life chapters', async () => {
  const user = userEvent.setup();
  sessionStorage.setItem('spotystats-moment:explore-discography', '1');
  const invalidChapter: ParsedChapter = {
    id: 'bad',
    title: 'Invalid date',
    note: '',
    from_day: '2023-02-30',
    to_day: '2025-05-31',
  };
  const stories = {
    from: '2023-09-01',
    to: '2025-05-31',
    months: [
      {
        month: '2023-09',
        events: 40,
        measured_ms: 3600000,
        leaders: [
          {
            key: 'alpha',
            name: 'Alpha',
            events: 25,
            measured_ms: 2400000,
            share: 0.625,
            time_share: 0.66,
          },
        ],
      },
    ],
    turning_points: [],
    era_names: [],
    media: {},
  };

  mountApp({
    path: '/?tab=explore&section=chapters&range=6m',
    session: { authenticated: true },
    revision,
    responder: (url) => {
      if (url === '/api/chapters') return { chapters: [invalidChapter] };
      if (url.startsWith('/api/listening-stories')) return stories;
      if (url.startsWith('/api/chapter-summary'))
        return {
          summary: { events: 40, measured_ms: 3600000 },
          artists: [{ key: 'alpha', name: 'Alpha' }],
        };
      return report;
    },
  });

  const filterBtn = await screen.findByRole('button', {
    name: 'Filter views by chapter',
  });
  const replaceSpy = vi.spyOn(window.history, 'replaceState');
  const pushSpy = vi.spyOn(window.history, 'pushState');
  await user.click(filterBtn);

  expect(replaceSpy).not.toHaveBeenCalled();
  expect(pushSpy).not.toHaveBeenCalled();
  expect(window.location.search).toBe('?tab=explore&section=chapters&range=6m');

  replaceSpy.mockRestore();
  pushSpy.mockRestore();
});
