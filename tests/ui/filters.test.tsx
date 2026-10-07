// tests/ui/filters.test.tsx
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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

it('offers the five period choices and reports the selection', () => {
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
  fireEvent.click(screen.getByRole('button', { name: 'Last 12 months' }));
  expect(update).toHaveBeenCalledWith('range', '12m');
});

it('shows date inputs only for custom dates', () => {
  render(
    <PeriodPicker filters={{ ...base, range: 'custom' }} update={vi.fn()} />,
  );
  expect(screen.getByLabelText('From')).toBeInTheDocument();
  expect(screen.getByLabelText('Through')).toBeInTheDocument();
});

it('badges More filters when any advanced filter differs from its default', () => {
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
  fireEvent.click(toggle);
  expect(screen.getByLabelText('Content')).toHaveValue('podcast');
  expect(screen.getByLabelText('Count')).toBeInTheDocument();
  expect(screen.getByLabelText('Timezone')).toBeInTheDocument();
  expect(screen.queryByLabelText('Window ends')).not.toBeInTheDocument();
});

it('shows Window ends for rolling periods', () => {
  render(
    <MoreFilters
      filters={{ ...base, range: '6m' }}
      defaultTimezone="UTC"
      update={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /More filters/ }));
  expect(screen.getByLabelText('Window ends')).toBeInTheDocument();
});
