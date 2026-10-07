import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { YourData } from '../../src/components/YourData';
import { report } from './fixtures/report';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const mount = (section: string) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const body = input.startsWith('/api/explore/coverage')
        ? { year: 2026, first: null, last: null, days: [] }
        : {};
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <YourData
        section={section}
        query="timezone=UTC"
        timezone="UTC"
        report={report}
        onSection={vi.fn()}
      />
    </QueryClientProvider>,
  );
};

it('shows one archive group per tab', async () => {
  mount('library');
  expect(
    screen.getByRole('navigation', { name: 'Your data sections' }),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole('heading', { name: 'Library management' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'Import & backup' }),
  ).not.toBeInTheDocument();
});

it('includes Coverage calendar', async () => {
  mount('coverage');
  expect(
    screen.getByRole('button', { name: 'Coverage calendar' }),
  ).toHaveAttribute('aria-current', 'page');
  expect(
    await screen.findByRole('heading', { name: 'A year, day by day.' }),
  ).toBeInTheDocument();
});
