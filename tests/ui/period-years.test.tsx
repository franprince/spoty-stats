// tests/ui/period-years.test.tsx
import { afterEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { PeriodPicker } from '../../src/components/filters/PeriodPicker';
import {
  selectedYear,
  yearChoices,
} from '../../src/components/filters/period-years';
import type { Filters } from '../../src/shared/types';
import { mountApp } from './fixtures/app-harness';
import { report } from './fixtures/report';
import { emptyTimeline } from './fixtures/home-timeline';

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
  first_day: '2015-03-03',
  last_day: '2026-11-17',
};
const revision = {
  revision: 1,
  catalog_revision: 0,
  instance: 'test',
  version: 'test',
  ...archive,
};
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, '', '/');
});
/** The picker with real filter state, as the app shell holds it. */
function StatefulPicker() {
  const [filters, setFilters] = useState(base);
  return (
    <>
      <PeriodPicker
        filters={filters}
        archive={archive}
        update={(key, value) => setFilters((old) => ({ ...old, [key]: value }))}
      />
      <output>{`${filters.range} ${filters.from} ${filters.to}`}</output>
    </>
  );
}
const yearControl = () =>
  screen.getByRole('combobox', { name: 'Calendar year' });

it('lists every year from the first to the last recorded day, newest first', () => {
  const years = yearChoices(archive);
  expect(years.map((choice) => choice.year)).toEqual([
    2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018, 2017, 2016, 2015,
  ]);
  // Only the edges can be partial, and the year in progress never reads as complete.
  expect(years[0]).toEqual({
    year: 2026,
    label: '2026 · so far',
    note: 'Records for 2026 run through 2026-11-17 so far.',
  });
  expect(years.at(-1)).toEqual({
    year: 2015,
    label: '2015 · partial',
    note: 'Records for 2015 start on 2015-03-03.',
  });
  expect(years[3]).toEqual({ year: 2023, label: '2023', note: null });
  // An archive that ended in an earlier year is partial, not "so far".
  expect(
    yearChoices({
      day: '2026-11-18',
      first_day: '2024-02-10',
      last_day: '2024-06-12',
    }),
  ).toEqual([
    {
      year: 2024,
      label: '2024 · partial',
      note: 'Records for 2024 run from 2024-02-10 to 2024-06-12.',
    },
  ]);
  expect(
    yearChoices({
      day: '2027-01-02',
      first_day: '2023-01-01',
      last_day: '2024-12-31',
    }),
  ).toEqual([
    { year: 2024, label: '2024', note: null },
    { year: 2023, label: '2023', note: null },
  ]);
});

it('offers no years for an empty or unknown archive, but keeps a selected one', () => {
  expect(yearChoices(undefined)).toEqual([]);
  expect(yearChoices({ day: '2026-11-18' })).toEqual([]);
  expect(
    yearChoices({ day: '2026-11-18', first_day: null, last_day: null }),
  ).toEqual([]);
  expect(yearChoices(undefined, 2023)).toEqual([
    { year: 2023, label: '2023', note: null },
  ]);
  expect(yearChoices(archive, 2030).map((choice) => choice.year)).toEqual([
    2030, 2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018, 2017, 2016,
    2015,
  ]);
});

it('recognizes only an exact calendar year as a year selection', () => {
  const custom = (from: string, to: string): Filters => ({
    ...base,
    range: 'custom',
    from,
    to,
  });
  expect(selectedYear(custom('2023-01-01', '2023-12-31'))).toBe(2023);
  expect(selectedYear(custom('2023-01-01', '2023-12-30'))).toBeNull();
  expect(selectedYear(custom('2023-01-02', '2023-12-31'))).toBeNull();
  expect(selectedYear(custom('2023-01-01', '2024-12-31'))).toBeNull();
  expect(selectedYear(custom('', ''))).toBeNull();
  // Leftover dates from an earlier year choice do not count under another range.
  expect(
    selectedYear({ ...custom('2023-01-01', '2023-12-31'), range: 'all' }),
  ).toBeNull();
});

it('keeps the year control disabled until the recorded span is known', () => {
  render(<PeriodPicker filters={base} update={vi.fn()} />);
  expect(yearControl()).toBeDisabled();
  expect(yearControl()).toHaveDisplayValue('Year');
});

it('sets the inclusive custom range of the chosen year', async () => {
  const user = userEvent.setup();
  const update = vi.fn();
  render(<PeriodPicker filters={base} update={update} archive={archive} />);
  const year = within(screen.getByRole('group', { name: 'Period' })).getByRole(
    'combobox',
    { name: 'Calendar year' },
  );
  expect(year).toBeEnabled();
  expect(year).toHaveDisplayValue('Year');
  // Twelve years stay one compact control: a placeholder plus one option each.
  expect(within(year).getAllByRole('option')).toHaveLength(13);
  await user.selectOptions(year, '2023');
  expect(update.mock.calls).toEqual([
    ['from', '2023-01-01'],
    ['to', '2023-12-31'],
    ['range', 'custom'],
  ]);
});

it('commits a calendar year via onApplyCustom, clears an open draft, and closes the popover', async () => {
  const user = userEvent.setup();
  const update = vi.fn();
  const onApplyCustom = vi.fn();
  const onClose = vi.fn();
  render(
    <PeriodPicker
      filters={base}
      update={update}
      archive={archive}
      onApplyCustom={onApplyCustom}
      onClose={onClose}
    />,
  );

  // Open a custom date draft first to verify selecting a year dismisses it.
  await user.click(screen.getByRole('button', { name: 'Custom dates' }));
  expect(screen.getByLabelText('From')).toBeInTheDocument();

  await user.selectOptions(yearControl(), '2023');
  expect(onApplyCustom).toHaveBeenCalledTimes(1);
  expect(onApplyCustom).toHaveBeenCalledWith('2023-01-01', '2023-12-31');
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(update).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('From')).not.toBeInTheDocument();
});

it('shows a full-year custom range as that year, not as custom dates', () => {
  render(
    <PeriodPicker
      filters={{
        ...base,
        range: 'custom',
        from: '2023-01-01',
        to: '2023-12-31',
      }}
      update={vi.fn()}
      archive={archive}
    />,
  );
  expect(yearControl()).toHaveDisplayValue('2023');
  expect(screen.getByRole('button', { name: 'Custom dates' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  expect(screen.queryByLabelText('From')).not.toBeInTheDocument();
  expect(screen.queryByText(/Records for/)).not.toBeInTheDocument();
});

it('keeps other custom ranges as custom dates', () => {
  render(
    <PeriodPicker
      filters={{
        ...base,
        range: 'custom',
        from: '2023-01-01',
        to: '2023-06-30',
      }}
      update={vi.fn()}
      archive={archive}
    />,
  );
  expect(yearControl()).toHaveDisplayValue('Year');
  expect(screen.getByRole('button', { name: 'Custom dates' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(screen.getByLabelText('From')).toHaveValue('2023-01-01');
});

it('says how far a partial year reaches and describes the control with it', async () => {
  const user = userEvent.setup();
  render(<StatefulPicker />);
  await user.selectOptions(yearControl(), '2026');
  expect(yearControl()).toHaveDisplayValue('2026 · so far');
  expect(yearControl()).toHaveAccessibleDescription(
    'Records for 2026 run through 2026-11-17 so far.',
  );
  await user.selectOptions(yearControl(), '2020');
  expect(yearControl()).toHaveDisplayValue('2020');
  expect(yearControl()).not.toHaveAccessibleDescription();
  expect(screen.queryByText(/Records for/)).not.toBeInTheDocument();
});

it('moves between a year, custom dates and rolling periods', async () => {
  const user = userEvent.setup();
  render(<StatefulPicker />);
  const selection = screen.getByRole('status');
  await user.selectOptions(yearControl(), '2023');
  expect(selection).toHaveTextContent('custom 2023-01-01 2023-12-31');
  expect(yearControl()).toHaveDisplayValue('2023');
  expect(screen.getByRole('button', { name: 'All history' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  // Custom dates starts from the year so it can be narrowed.
  await user.click(screen.getByRole('button', { name: 'Custom dates' }));
  expect(screen.getByRole('button', { name: 'Custom dates' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(yearControl()).toHaveDisplayValue('Year');
  expect(screen.getByLabelText('From')).toHaveValue('2023-01-01');
  expect(screen.getByLabelText('Through')).toHaveValue('2023-12-31');
  await user.selectOptions(yearControl(), '2019');
  expect(selection).toHaveTextContent('custom 2019-01-01 2019-12-31');
  expect(screen.queryByLabelText('From')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Last 12 months' }));
  expect(selection).toHaveTextContent(/^12m /);
  expect(yearControl()).toHaveDisplayValue('Year');
});

it('follows the period buttons in the tab order', async () => {
  const user = userEvent.setup();
  render(<StatefulPicker />);
  screen.getByRole('button', { name: 'Custom dates' }).focus();
  await user.tab();
  expect(yearControl()).toHaveFocus();
  await user.selectOptions(yearControl(), '2024');
  expect(screen.getByRole('status')).toHaveTextContent(
    'custom 2024-01-01 2024-12-31',
  );
});

it('lists years from the app shell revision and keeps the year across views', async () => {
  const user = userEvent.setup();
  localStorage.setItem(
    'archive-filters',
    JSON.stringify({ timezone: 'Asia/Tokyo' }),
  );
  const { calls } = mountApp({
    session: { authenticated: true },
    revision,
    responder: (url) =>
      url.startsWith('/api/home-timeline') ? emptyTimeline : report,
  });
  // The period and filters sit behind one control in the top bar.
  const toggle = await screen.findByRole('button', {
    name: /^Period and filters/,
  });
  await user.click(toggle);
  const year = screen.getByRole('combobox', { name: 'Calendar year' });
  await waitFor(() => expect(year).toBeEnabled());
  // Home starts with session, revision poll, timeline, and the period bar's chapters list only.
  expect(new Set(calls.map((url) => url.split('?')[0]))).toEqual(
    new Set([
      '/api/session',
      '/api/analytics/revision',
      '/api/home-timeline',
      '/api/chapters',
    ]),
  );
  expect(calls).toContain('/api/analytics/revision?timezone=Asia%2FTokyo');
  await user.selectOptions(year, '2023');
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  const selection =
    'timezone=Asia%2FTokyo&range=custom&anchor=latest&from=2023-01-01&to=2023-12-31';
  await waitFor(() =>
    expect(
      calls.some((url) => url.startsWith('/api/home-timeline?' + selection)),
    ).toBe(true),
  );
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  // The saved preference keeps its shape: the timezone, never the period.
  expect(localStorage.getItem('archive-filters')).toBe(
    JSON.stringify({ timezone: 'Asia/Tokyo' }),
  );
  await user.click(
    within(
      screen.getByRole('navigation', { name: 'Main navigation' }),
    ).getByRole('link', { name: 'Favorites' }),
  );
  await waitFor(() =>
    expect(
      calls.some(
        (url) => url.startsWith('/api/rankings?') && url.includes(selection),
      ),
    ).toBe(true),
  );
  // Reopen the panel to verify the year persisted across views.
  await user.click(
    screen.getByRole('button', { name: /^Period and filters:/ }),
  );
  expect(yearControl()).toHaveDisplayValue('2023');
  expect(window.location.search).toBe(
    '?tab=favorites&section=top&range=custom&from=2023-01-01&to=2023-12-31',
  );
});

it('switches between calendar years with one atomic replaceState call and keeps partial-year notes on reopen', async () => {
  const user = userEvent.setup();
  mountApp({
    path: '/?tab=home&range=custom&from=2022-01-01&to=2022-12-31',
    session: { authenticated: true },
    revision,
    responder: (url) =>
      url.startsWith('/api/home-timeline') ? emptyTimeline : report,
  });

  const toggle = await screen.findByRole('button', {
    name: /^Period and filters:/,
  });
  await user.click(toggle);
  const year = screen.getByRole('combobox', { name: 'Calendar year' });
  await waitFor(() => expect(year).toBeEnabled());
  expect(year).toHaveDisplayValue('2022');

  const replaceSpy = vi.spyOn(window.history, 'replaceState');
  try {
    await user.selectOptions(year, '2024');
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe(
      '?tab=home&range=custom&from=2024-01-01&to=2024-12-31',
    );
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveTextContent('2024 · Music');

    replaceSpy.mockClear();
    await user.click(toggle);
    await user.selectOptions(yearControl(), '2026');
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe(
      '?tab=home&range=custom&from=2026-01-01&to=2026-12-31',
    );
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await user.click(toggle);
    expect(yearControl()).toHaveDisplayValue('2026 · so far');
    expect(yearControl()).toHaveAccessibleDescription(
      'Records for 2026 run through 2026-11-17 so far.',
    );
  } finally {
    replaceSpy.mockRestore();
  }
});

it('buffers custom dates on Home with inline swap and commits once on Apply', async () => {
  const user = userEvent.setup();
  const { calls } = mountApp({
    path: '/?tab=home',
    session: { authenticated: true },
    revision,
    responder: (url) =>
      url.startsWith('/api/home-timeline') ? emptyTimeline : report,
  });

  const toggle = await screen.findByRole('button', {
    name: /^Period and filters:/,
  });
  expect(toggle).toHaveTextContent('All history · Music');
  await user.click(toggle);
  await user.click(screen.getByRole('button', { name: 'Custom dates' }));

  // Still on All history in URL and header pill; no range=custom query fired.
  expect(toggle).toHaveTextContent('All history · Music');
  expect(window.location.search).toBe('?tab=home');
  expect(calls.filter((u) => /[?&]range=custom/.test(u))).toEqual([]);

  const fromInput = screen.getByLabelText('From');
  const throughInput = screen.getByLabelText('Through');
  await user.clear(fromInput);
  await user.type(fromInput, '2026-06-01');
  await user.clear(throughInput);
  await user.type(throughInput, '2025-01-01');

  expect(
    screen.getByText('Start date must be on or before end date.'),
  ).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
  expect(toggle).toHaveTextContent('All history · Music');
  expect(window.location.search).toBe('?tab=home');

  await user.click(screen.getByRole('button', { name: 'Swap dates' }));
  expect(fromInput).toHaveValue('2025-01-01');
  expect(throughInput).toHaveValue('2026-06-01');
  expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();

  await user.click(screen.getByRole('button', { name: 'Apply' }));
  expect(toggle).toHaveTextContent('2025-01-01 – 2026-06-01 · Music');
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(window.location.search).toBe(
    '?tab=home&range=custom&from=2025-01-01&to=2026-06-01',
  );
  await waitFor(() =>
    expect(
      calls.filter(
        (u) =>
          u.startsWith('/api/home-timeline?') &&
          u.includes(
            'range=custom&anchor=latest&from=2025-01-01&to=2026-06-01',
          ),
      ).length,
    ).toBeGreaterThan(0),
  );
});

it('shows actionable recovery controls for a malformed deep-linked custom date URL', async () => {
  const user = userEvent.setup();
  mountApp({
    path: '/?tab=home&range=custom&from=2026-06-01&to=2025-01-01',
    session: { authenticated: true },
    revision,
    responder: (url) =>
      url.startsWith('/api/home-timeline') ? emptyTimeline : report,
  });

  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('2026-06-01 – 2025-01-01');
  const swapBtn = within(alert).getByRole('button', { name: 'Swap dates' });
  const openBtn = within(alert).getByRole('button', {
    name: 'Open date picker',
  });
  const resetBtn = within(alert).getByRole('button', {
    name: 'Reset to All history',
  });
  expect(swapBtn).toBeEnabled();
  expect(openBtn).toBeEnabled();
  expect(resetBtn).toBeEnabled();

  // Open date picker opens the panel pre-populated with the inverted dates
  // and hides the page-level recovery notice while the picker is open.
  await user.click(openBtn);
  expect(screen.getByLabelText('From')).toHaveValue('2026-06-01');
  expect(screen.getByLabelText('Through')).toHaveValue('2025-01-01');
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  expect(screen.getAllByRole('button', { name: 'Swap dates' })).toHaveLength(1);

  // Closing the popover without fixing restores the recovery notice, where Swap dates applies the valid range.
  await user.keyboard('{Escape}');
  const restoredAlert = screen.getByRole('alert');
  await user.click(
    within(restoredAlert).getByRole('button', { name: 'Swap dates' }),
  );
  expect(
    screen.queryByRole('button', { name: 'Reset to All history' }),
  ).not.toBeInTheDocument();
  expect(window.location.search).toBe(
    '?tab=home&range=custom&from=2025-01-01&to=2026-06-01',
  );
});
