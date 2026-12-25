// tests/ui/filters.test.tsx
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { PeriodControl } from '../../src/components/filters/PeriodControl';
import { PeriodPicker } from '../../src/components/filters/PeriodPicker';
import {
  MoreFilters,
  changedFilterCount,
  hasActiveFilters,
} from '../../src/components/filters/MoreFilters';
import type { Filters } from '../../src/shared/types';
import { defaultCoverage, mountApp } from './fixtures/app-harness';
import { singleYearCoverage } from './fixtures/explore';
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
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, '', '/');
});

it('offers the five period choices and reports the selection', async () => {
  const user = userEvent.setup();
  const update = vi.fn();
  render(<PeriodPicker filters={base} update={update} />);
  const group = screen.getByRole('group', { name: 'Period' });
  expect(
    [...group.querySelectorAll('button')].map((b) => b.textContent),
  ).toEqual([
    'All history',
    'Last 12 months',
    '6 months',
    '28 days',
    'Custom dates',
  ]);
  expect(screen.getByRole('button', { name: 'All history' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await user.click(screen.getByRole('button', { name: 'Last 12 months' }));
  expect(update).toHaveBeenCalledWith('range', '12m');
});

it('shows date inputs only for custom dates', () => {
  render(
    <PeriodPicker filters={{ ...base, range: 'custom' }} update={vi.fn()} />,
  );
  expect(screen.getByLabelText('From')).toBeInTheDocument();
  expect(screen.getByLabelText('Through')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
});

it('buffers custom dates in draft state, validates inline, swaps inverted dates, and commits atomically on Apply', async () => {
  const user = userEvent.setup();
  const update = vi.fn();
  const onApplyCustom = vi.fn();
  const onClose = vi.fn();
  render(
    <PeriodPicker
      filters={base}
      update={update}
      onApplyCustom={onApplyCustom}
      onClose={onClose}
      archive={{
        day: '2026-12-18',
        first_day: '2024-01-01',
        last_day: '2026-12-17',
      }}
    />,
  );

  // Clicking Custom dates opens draft inputs without calling update.
  await user.click(screen.getByRole('button', { name: 'Custom dates' }));
  expect(update).not.toHaveBeenCalled();
  expect(onApplyCustom).not.toHaveBeenCalled();
  const fromInput = screen.getByLabelText('From');
  const throughInput = screen.getByLabelText('Through');
  expect(fromInput).toHaveValue('2024-01-01');
  expect(throughInput).toHaveValue('2026-12-17');
  expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();

  // Entering an inverted range shows inline validation and disables Apply.
  await user.clear(fromInput);
  await user.type(fromInput, '2026-06-01');
  await user.clear(throughInput);
  await user.type(throughInput, '2025-01-01');
  expect(update).not.toHaveBeenCalled();
  expect(
    screen.getByText('Start date must be on or before end date.'),
  ).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();

  // Swap dates fixes the order, clears the error, moves focus to From, and enables Apply.
  await user.click(screen.getByRole('button', { name: 'Swap dates' }));
  expect(fromInput).toHaveValue('2025-01-01');
  expect(throughInput).toHaveValue('2026-06-01');
  expect(fromInput).toHaveFocus();
  expect(
    screen.queryByText('Start date must be on or before end date.'),
  ).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();

  // Apply commits atomically and closes the popover.
  await user.click(screen.getByRole('button', { name: 'Apply' }));
  expect(onApplyCustom).toHaveBeenCalledTimes(1);
  expect(onApplyCustom).toHaveBeenCalledWith('2025-01-01', '2026-06-01');
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(update).not.toHaveBeenCalled();
});

it('discards custom date draft on Cancel and restores the active period chip', async () => {
  const user = userEvent.setup();
  const update = vi.fn();
  render(<PeriodPicker filters={base} update={update} />);

  await user.click(screen.getByRole('button', { name: 'Custom dates' }));
  expect(screen.getByRole('button', { name: 'Custom dates' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(screen.getByLabelText('From')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByLabelText('From')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'All history' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(update).not.toHaveBeenCalled();
});

it('reverts uncommitted edits and closes on Cancel for an active non-year custom range', async () => {
  const user = userEvent.setup();
  const update = vi.fn();
  const onClose = vi.fn();
  const customFilters: Filters = {
    ...base,
    range: 'custom',
    from: '2025-03-01',
    to: '2025-06-15',
  };
  render(
    <PeriodPicker
      filters={customFilters}
      update={update}
      onClose={onClose}
      archive={{
        day: '2026-12-18',
        first_day: '2024-01-01',
        last_day: '2026-12-17',
      }}
    />,
  );

  const fromInput = screen.getByLabelText('From');
  const throughInput = screen.getByLabelText('Through');
  const applyBtn = screen.getByRole('button', { name: 'Apply' });
  const cancelBtn = screen.getByRole('button', { name: 'Cancel' });
  // Apply and Cancel are grouped inside .period-actions so they wrap together.
  const actions = applyBtn.closest('.period-actions');
  expect(actions).not.toBeNull();
  expect(cancelBtn.closest('.period-actions')).toBe(actions);

  // Edit the start date to an uncommitted value, then Cancel.
  await user.clear(fromInput);
  await user.type(fromInput, '2025-08-01');
  expect(fromInput).toHaveValue('2025-08-01');
  expect(throughInput).toHaveValue('2025-06-15');

  await user.click(cancelBtn);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(fromInput).toHaveValue('2025-03-01');
  expect(throughInput).toHaveValue('2025-06-15');
  expect(update).not.toHaveBeenCalled();
});

it('restores a full calendar year on Cancel without closing the popover', async () => {
  const user = userEvent.setup();
  const update = vi.fn();
  const onClose = vi.fn();
  const yearFilters: Filters = {
    ...base,
    range: 'custom',
    from: '2025-01-01',
    to: '2025-12-31',
  };
  render(
    <PeriodPicker
      filters={yearFilters}
      update={update}
      onClose={onClose}
      archive={{
        day: '2026-12-18',
        first_day: '2024-01-01',
        last_day: '2026-12-17',
      }}
    />,
  );

  await user.click(screen.getByRole('button', { name: 'Custom dates' }));
  expect(screen.getByLabelText('From')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('From')).not.toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Calendar year' })).toHaveValue(
    '2025',
  );
  expect(update).not.toHaveBeenCalled();
});

it('clears abandoned custom date drafts when PeriodControl is dismissed and reopened', async () => {
  const user = userEvent.setup();
  const archive = {
    day: '2026-12-18',
    first_day: '2024-01-01',
    last_day: '2026-12-17',
  };
  render(
    <div>
      <button type="button">Outside</button>
      <PeriodControl
        filters={base}
        defaultTimezone="UTC"
        update={vi.fn()}
        archive={archive}
      />
    </div>,
  );

  const toggle = screen.getByRole('button', { name: /Period and filters/ });

  const openEnterInvalidDraft = async () => {
    await user.click(toggle);
    await user.click(screen.getByRole('button', { name: 'Custom dates' }));
    const fromInput = screen.getByLabelText('From');
    const throughInput = screen.getByLabelText('Through');
    await user.clear(fromInput);
    await user.type(fromInput, '2026-06-01');
    await user.clear(throughInput);
    await user.type(throughInput, '2025-01-01');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Start date must be on or before end date.',
    );
  };

  const assertCleanOnReopen = async () => {
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(screen.getByRole('button', { name: 'All history' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.queryByLabelText('From')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.click(toggle);
  };

  // Dismiss via Escape.
  await openEnterInvalidDraft();
  await user.keyboard('{Escape}');
  await assertCleanOnReopen();

  // Dismiss via outside click.
  await openEnterInvalidDraft();
  await user.click(screen.getByRole('button', { name: 'Outside' }));
  await assertCleanOnReopen();

  // Dismiss via header toggle button.
  await openEnterInvalidDraft();
  await user.click(toggle);
  await assertCleanOnReopen();
});

it('suppresses the page-level URL recovery notice while the period popover is open', async () => {
  const user = userEvent.setup();
  mountApp({
    path: '/?tab=home&range=custom&from=2026-06-01&to=2025-01-01',
    session: { authenticated: true },
    revision: {
      revision: 1,
      catalog_revision: 0,
      instance: 'test',
      version: 'test',
      day: '2026-11-18',
      first_day: '2015-03-03',
      last_day: '2026-11-17',
    },
    responder: (url) =>
      url.startsWith('/api/home-timeline') ? emptyTimeline : report,
  });

  const banner = await screen.findByRole('alert');
  expect(banner).toHaveClass('period-recovery-notice');

  // Opening the date picker hides the page-level banner so only the inline alert renders.
  await user.click(
    within(banner).getByRole('button', { name: 'Open date picker' }),
  );
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Start date must be on or before end date.',
  );
  expect(screen.getAllByRole('button', { name: 'Swap dates' })).toHaveLength(1);
  expect(
    screen.queryByRole('button', { name: 'Reset to All history' }),
  ).not.toBeInTheDocument();

  // Closing the popover without fixing restores the page-level recovery notice.
  await user.keyboard('{Escape}');
  const restored = screen.getByRole('alert');
  expect(restored).toHaveClass('period-recovery-notice');
  expect(
    within(restored).getByRole('button', { name: 'Open date picker' }),
  ).toBeInTheDocument();
});

it('badges More filters when any advanced filter differs from its default', async () => {
  const user = userEvent.setup();
  expect(changedFilterCount(base, 'UTC')).toBe(0);
  expect(
    changedFilterCount(
      {
        ...base,
        content: 'podcast',
        minimum_ms: 30000,
        timezone: 'Asia/Tokyo',
      },
      'UTC',
    ),
  ).toBe(3);
  render(
    <MoreFilters
      filters={{ ...base, content: 'podcast' }}
      defaultTimezone="UTC"
      update={vi.fn()}
    />,
  );
  const toggle = screen.getByRole('button', { name: /More filters/ });
  expect(toggle).toHaveTextContent('1');
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await user.click(toggle);
  expect(screen.getByLabelText('Content')).toHaveValue('podcast');
  expect(screen.getByLabelText('Count')).toBeInTheDocument();
  expect(screen.getByLabelText('Timezone')).toBeInTheDocument();
  expect(screen.queryByLabelText('Window ends')).not.toBeInTheDocument();
});

it('shows Window ends for rolling periods', async () => {
  const user = userEvent.setup();
  render(
    <MoreFilters
      filters={{ ...base, range: '6m' }}
      defaultTimezone="UTC"
      update={vi.fn()}
    />,
  );
  await user.click(screen.getByRole('button', { name: /More filters/ }));
  expect(screen.getByLabelText('Window ends')).toBeInTheDocument();
});

it('counts and renders only enabled filter dimensions', async () => {
  const user = userEvent.setup();
  const changed: Filters = {
    ...base,
    range: '6m',
    anchor: 'today',
    content: 'podcast',
    minimum_ms: 30000,
    timezone: 'Asia/Tokyo',
  };
  const spokenCaps = {
    period: true,
    content: false,
    count: true,
    timezone: true,
  };
  expect(changedFilterCount(changed, 'UTC', spokenCaps)).toBe(3);
  const { rerender } = render(
    <MoreFilters
      filters={changed}
      defaultTimezone="UTC"
      update={vi.fn()}
      capabilities={spokenCaps}
    />,
  );
  await user.click(screen.getByRole('button', { name: /More filters/ }));
  expect(screen.queryByLabelText('Content')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Window ends')).toBeInTheDocument();
  expect(screen.getByLabelText('Count')).toBeInTheDocument();
  expect(screen.getByLabelText('Timezone')).toBeInTheDocument();

  const compareCaps = {
    period: false,
    content: true,
    count: true,
    timezone: true,
  };
  expect(changedFilterCount(changed, 'UTC', compareCaps)).toBe(3);
  rerender(
    <MoreFilters
      filters={changed}
      defaultTimezone="UTC"
      update={vi.fn()}
      capabilities={compareCaps}
      alwaysOpen
    />,
  );
  expect(
    screen.queryByRole('button', { name: /More filters/ }),
  ).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Window ends')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Content')).toBeInTheDocument();
  expect(screen.getByLabelText('Count')).toBeInTheDocument();
  expect(screen.getByLabelText('Timezone')).toBeInTheDocument();
});

it('detects active filters only for enabled capabilities', () => {
  expect(hasActiveFilters(base, 'UTC')).toBe(false);
  expect(hasActiveFilters({ ...base, range: '6m' }, 'UTC')).toBe(true);
  expect(
    hasActiveFilters(
      { ...base, range: 'custom', from: '2025-01-01', to: '2025-12-31' },
      'UTC',
    ),
  ).toBe(true);
  expect(
    hasActiveFilters({ ...base, range: '6m', anchor: 'today' }, 'UTC'),
  ).toBe(true);
  expect(hasActiveFilters({ ...base, content: 'all' }, 'UTC')).toBe(true);
  expect(hasActiveFilters({ ...base, minimum_ms: 30000 }, 'UTC')).toBe(true);
  expect(hasActiveFilters({ ...base, timezone: 'Asia/Tokyo' }, 'UTC')).toBe(
    true,
  );

  // Disabled dimensions do not mark the view as having active filters.
  const timezoneOnly = {
    period: false,
    content: false,
    count: false,
    timezone: true,
  };
  expect(
    hasActiveFilters(
      { ...base, range: '6m', content: 'podcast', minimum_ms: 30000 },
      'UTC',
      timezoneOnly,
    ),
  ).toBe(false);
  expect(
    hasActiveFilters({ ...base, timezone: 'Asia/Tokyo' }, 'UTC', timezoneOnly),
  ).toBe(true);

  const contentOnly = {
    period: false,
    content: true,
    count: false,
    timezone: false,
  };
  expect(
    hasActiveFilters(
      { ...base, range: '6m', timezone: 'Asia/Tokyo', minimum_ms: 30000 },
      'UTC',
      contentOnly,
    ),
  ).toBe(false);
  expect(
    hasActiveFilters({ ...base, content: 'podcast' }, 'UTC', contentOnly),
  ).toBe(true);
});

it('shows Reset filters inside the popover only when active, closes, restores focus, and discards custom drafts', async () => {
  const user = userEvent.setup();
  const onReset = vi.fn();
  const archive = {
    day: '2026-12-18',
    first_day: '2024-01-01',
    last_day: '2026-12-17',
  };
  const { rerender } = render(
    <PeriodControl
      filters={base}
      defaultTimezone="UTC"
      update={vi.fn()}
      onReset={onReset}
      archive={archive}
    />,
  );

  const toggle = screen.getByRole('button', { name: /Period and filters/ });
  await user.click(toggle);
  expect(
    screen.queryByRole('button', { name: 'Reset filters' }),
  ).not.toBeInTheDocument();

  // Rerender with an active secondary filter; Reset filters appears.
  rerender(
    <PeriodControl
      filters={{ ...base, content: 'all' }}
      defaultTimezone="UTC"
      update={vi.fn()}
      onReset={onReset}
      archive={archive}
    />,
  );
  const resetBtn = screen.getByRole('button', { name: 'Reset filters' });
  expect(resetBtn).toBeVisible();

  // Start an uncommitted custom date draft, then click Reset filters.
  await user.click(screen.getByRole('button', { name: 'Custom dates' }));
  expect(screen.getByLabelText('From')).toBeInTheDocument();

  await user.click(resetBtn);
  expect(onReset).toHaveBeenCalledTimes(1);
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(toggle).toHaveFocus();

  // Reopening shows the uncommitted custom date draft was discarded.
  await user.click(toggle);
  expect(screen.queryByLabelText('From')).not.toBeInTheDocument();
});

it('shows Reset filters on partial-capability views without period controls when an enabled filter is non-default', async () => {
  const user = userEvent.setup();
  const onReset = vi.fn();
  const timezoneOnly = {
    period: false,
    content: false,
    count: false,
    timezone: true,
  };
  const { rerender } = render(
    <PeriodControl
      filters={{ ...base, range: '6m', content: 'podcast' }}
      defaultTimezone="UTC"
      update={vi.fn()}
      onReset={onReset}
      capabilities={timezoneOnly}
    />,
  );

  const toggle = screen.getByRole('button', { name: /^Filters:/ });
  await user.click(toggle);
  expect(
    screen.queryByRole('button', { name: 'Reset filters' }),
  ).not.toBeInTheDocument();

  rerender(
    <PeriodControl
      filters={{ ...base, timezone: 'Asia/Tokyo' }}
      defaultTimezone="UTC"
      update={vi.fn()}
      onReset={onReset}
      capabilities={timezoneOnly}
    />,
  );
  const resetBtn = screen.getByRole('button', { name: 'Reset filters' });
  expect(resetBtn).toBeVisible();
  await user.click(resetBtn);
  expect(onReset).toHaveBeenCalledTimes(1);
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(toggle).toHaveFocus();
});

it('resets active filters including timezone from the header popover, persists timezone, updates URL, and restores focus', async () => {
  const user = userEvent.setup();
  const defaultTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const overrideTimezone =
    defaultTimezone === 'Asia/Tokyo' ? 'Europe/London' : 'Asia/Tokyo';
  localStorage.setItem(
    'archive-filters',
    JSON.stringify({ timezone: overrideTimezone }),
  );
  let serverTimezone = overrideTimezone;
  const savedPreferences: Array<Record<string, unknown>> = [];
  const fetchSpy = vi.fn(async (input: string, init?: RequestInit) => {
    if (input === '/api/session') {
      return new Response(
        JSON.stringify({
          authenticated: true,
          password_required: false,
          preferences: {
            timezone: serverTimezone,
            theme: 'system',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (input === '/api/preferences' && init?.method === 'PATCH') {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      savedPreferences.push(body);
      if (typeof body.timezone === 'string') serverTimezone = body.timezone;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (input.startsWith('/api/analytics/revision')) {
      return new Response(
        JSON.stringify({
          revision: 1,
          catalog_revision: 0,
          instance: 'test',
          version: 'test',
          day: '2026-11-18',
          first_day: '2015-03-03',
          last_day: '2026-11-17',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    const payload = input.startsWith('/api/home-timeline')
      ? emptyTimeline
      : report;
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchSpy);

  mountApp({
    path: '/?tab=favorites&section=top&range=6m&content=all&minimum_ms=30000',
  });

  const toggle = await screen.findByRole('button', {
    name: /^Period and filters:/,
  });
  expect(toggle).toHaveTextContent('6 months · All content');
  expect(toggle).toHaveTextContent('+2');

  await user.click(toggle);
  const resetBtn = screen.getByRole('button', { name: 'Reset filters' });
  expect(resetBtn).toBeVisible();

  await user.click(resetBtn);

  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(toggle).toHaveFocus();
  expect(toggle).toHaveTextContent('All history · Music');
  expect(toggle).not.toHaveTextContent('+');
  expect(window.location.search).toBe('?tab=favorites&section=top&kind=tracks');
  expect(JSON.parse(localStorage.getItem('archive-filters') || '{}')).toEqual({
    timezone: defaultTimezone,
  });
  expect(savedPreferences).toContainEqual({ timezone: defaultTimezone });
});

it('resets only enabled dimensions on Coverage, preserving period and content in the URL and when returning to Favorites', async () => {
  const user = userEvent.setup();
  const defaultTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const overrideTimezone =
    defaultTimezone === 'Asia/Tokyo' ? 'Europe/London' : 'Asia/Tokyo';
  localStorage.setItem(
    'archive-filters',
    JSON.stringify({ timezone: overrideTimezone }),
  );
  let serverTimezone = overrideTimezone;
  const savedPreferences: Array<Record<string, unknown>> = [];
  const fetchSpy = vi.fn(async (input: string, init?: RequestInit) => {
    if (input === '/api/session') {
      return new Response(
        JSON.stringify({
          authenticated: true,
          password_required: false,
          preferences: {
            timezone: serverTimezone,
            theme: 'system',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (input === '/api/preferences' && init?.method === 'PATCH') {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      savedPreferences.push(body);
      if (typeof body.timezone === 'string') serverTimezone = body.timezone;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (input.startsWith('/api/analytics/revision')) {
      return new Response(
        JSON.stringify({
          revision: 1,
          catalog_revision: 0,
          instance: 'test',
          version: 'test',
          day: '2026-11-18',
          first_day: '2015-03-03',
          last_day: '2026-11-17',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (input === '/api/archive') {
      return new Response(JSON.stringify({ coverage: defaultCoverage }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (input.startsWith('/api/explore/coverage')) {
      return new Response(JSON.stringify(singleYearCoverage()), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (input.startsWith('/api/rankings')) {
      const kind = new URLSearchParams(input.split('?')[1]).get('kind');
      return new Response(
        JSON.stringify({ kind, total: 0, offset: 0, limit: 50, items: [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    const payload = input.startsWith('/api/home-timeline')
      ? emptyTimeline
      : report;
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchSpy);

  mountApp({
    path: '/?tab=data&section=coverage&range=6m&anchor=today&content=podcast&minimum_ms=30000',
  });

  const coverageToggle = await screen.findByRole('button', {
    name: /^Filters:/,
  });
  expect(coverageToggle).toHaveTextContent(overrideTimezone);

  await user.click(coverageToggle);
  const resetBtn = screen.getByRole('button', { name: 'Reset filters' });
  expect(resetBtn).toBeVisible();

  await user.click(resetBtn);

  expect(coverageToggle).toHaveAttribute('aria-expanded', 'false');
  expect(coverageToggle).toHaveFocus();
  expect(coverageToggle).toHaveTextContent(defaultTimezone);
  expect(JSON.parse(localStorage.getItem('archive-filters') || '{}')).toEqual({
    timezone: defaultTimezone,
  });
  expect(savedPreferences).toContainEqual({ timezone: defaultTimezone });
  expect(window.location.search).toBe(
    '?tab=data&section=coverage&range=6m&anchor=today&content=podcast&minimum_ms=30000',
  );

  // Returning to Favorites keeps the hidden period, content, and count filters intact.
  await user.click(screen.getByRole('link', { name: 'Favorites' }));
  const favoritesToggle = await screen.findByRole('button', {
    name: /^Period and filters:/,
  });
  expect(window.location.search).toBe(
    '?tab=favorites&section=top&range=6m&anchor=today&content=podcast&minimum_ms=30000',
  );
  expect(favoritesToggle).toHaveTextContent('6 months · Podcasts');
  expect(favoritesToggle).toHaveTextContent('+2');
});

it('preserves invalid URL period recovery state when resetting timezone on a period-free view', async () => {
  const user = userEvent.setup();
  const defaultTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const overrideTimezone =
    defaultTimezone === 'Asia/Tokyo' ? 'Europe/London' : 'Asia/Tokyo';
  localStorage.setItem(
    'archive-filters',
    JSON.stringify({ timezone: overrideTimezone }),
  );
  let serverTimezone = overrideTimezone;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      if (input === '/api/session') {
        return new Response(
          JSON.stringify({
            authenticated: true,
            password_required: false,
            preferences: { timezone: serverTimezone, theme: 'system' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (input === '/api/preferences' && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        if (typeof body.timezone === 'string') serverTimezone = body.timezone;
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (input.startsWith('/api/analytics/revision')) {
        return new Response(
          JSON.stringify({
            revision: 1,
            catalog_revision: 0,
            instance: 'test',
            version: 'test',
            day: '2026-11-18',
            first_day: '2015-03-03',
            last_day: '2026-11-17',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (input === '/api/archive') {
        return new Response(JSON.stringify({ coverage: defaultCoverage }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (input.startsWith('/api/explore/coverage')) {
        return new Response(JSON.stringify(singleYearCoverage()), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (input.startsWith('/api/rankings')) {
        const kind = new URLSearchParams(input.split('?')[1]).get('kind');
        return new Response(
          JSON.stringify({ kind, total: 0, offset: 0, limit: 50, items: [] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify(report), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );

  mountApp({
    path: '/?tab=data&section=coverage&range=custom&from=2026-06-01&to=2025-01-01',
  });

  const coverageToggle = await screen.findByRole('button', {
    name: /^Filters:/,
  });
  await user.click(coverageToggle);
  await user.click(screen.getByRole('button', { name: 'Reset filters' }));

  // Returning to Favorites still surfaces the invalid custom date recovery notice.
  await user.click(screen.getByRole('link', { name: 'Favorites' }));
  const notice = await screen.findByRole('alert');
  expect(notice).toHaveClass('period-recovery-notice');
  expect(notice).toHaveTextContent(
    'Custom dates are out of order (2026-06-01 – 2025-01-01).',
  );
});
