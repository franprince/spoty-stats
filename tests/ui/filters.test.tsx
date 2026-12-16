// tests/ui/filters.test.tsx
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { PeriodPicker } from '../../src/components/filters/PeriodPicker';
import {
  MoreFilters,
  changedFilterCount,
} from '../../src/components/filters/MoreFilters';
import type { Filters } from '../../src/shared/types';

const base: Filters = {
  timezone: 'UTC',
  range: 'all',
  anchor: 'latest',
  from: '',
  to: '',
  content: 'music',
  minimum_ms: 0,
};
afterEach(cleanup);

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
