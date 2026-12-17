import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../../src/App';
import { SectionRail } from '../../src/components/SectionRail';
import { navigation } from '../../src/navigation';
import { report } from './fixtures/report';

const clients: QueryClient[] = [];

afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, '', '/');
});

const json = (value: unknown) =>
  new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

function mountApp(path: string, { review = 0 }: { review?: number } = {}) {
  history.replaceState(null, '', path);
  const coverage = {
    observations: 10,
    effective: 8,
    reconciled: 2,
    review,
    rejected: 0,
    revision: 3,
    first: '2024-01-01T00:00:00.000Z',
    last: '2026-06-15T00:00:00.000Z',
    sources: [
      {
        source: 'extended',
        count: 8,
        first: '2024-01-01T00:00:00.000Z',
        last: '2026-06-15T00:00:00.000Z',
      },
    ],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      if (input === '/api/session')
        return json({ authenticated: true, password_required: false });
      if (input.startsWith('/api/analytics/revision'))
        return json({
          revision: 3,
          catalog_revision: 1,
          version: 'test',
          instance: 'test',
          day: '2026-06-15',
          first_day: '2024-01-01',
          last_day: '2026-06-15',
        });
      if (input === '/api/archive') return json({ coverage });
      if (input.startsWith('/api/report'))
        return json({
          ...report,
          coverage: { ...report.coverage, ...coverage },
        });
      if (input.startsWith('/api/rankings'))
        return json({
          kind: 'tracks',
          total: 0,
          offset: 0,
          limit: 50,
          items: [],
        });
      if (input.startsWith('/api/chapters')) return json({ chapters: [] });
      if (input.startsWith('/api/explore/coverage'))
        return json({
          first: '2024-01-01',
          last: '2026-06-15',
          years: {
            '2026': [{ day: '2026-06-15', total: 2, sources: { extended: 2 } }],
          },
        });
      return json({});
    }),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(client);
  return render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
}

describe('SectionRail active section picker', () => {
  it('shows the active section label when collapsed and opens the section list on tap', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const explore = navigation.find((item) => item.id === 'explore')!;
    render(
      <SectionRail
        destination={explore}
        section="chapters"
        onSelect={onSelect}
      />,
    );

    const toggle = screen.getByRole('button', {
      name: 'Explore sections: Life chapters',
    });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveTextContent('Life chapters');
    expect(toggle).not.toHaveTextContent('Explore sections 8');

    const nav = screen.getByRole('navigation', { name: 'Explore sections' });
    expect(nav).toHaveAttribute('data-open', 'false');

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(nav).toHaveAttribute('data-open', 'true');

    await user.click(within(nav).getByRole('button', { name: 'Habits' }));
    expect(onSelect).toHaveBeenCalledWith('habits');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows Coverage calendar on Your data -> Coverage calendar', () => {
    const data = navigation.find((item) => item.id === 'data')!;
    render(
      <SectionRail destination={data} section="coverage" onSelect={vi.fn()} />,
    );
    const toggle = screen.getByRole('button', {
      name: 'Your data sections: Coverage calendar',
    });
    expect(toggle).toHaveTextContent('Coverage calendar');
  });
});

describe('scoped coverage banner', () => {
  it.each([
    ['Favorites -> On repeat', '/?tab=favorites&section=on-repeat'],
    ['Explore -> Life chapters', '/?tab=explore&section=chapters'],
    ['Your data -> Coverage calendar', '/?tab=data&section=coverage'],
  ])(
    'hides the top coverage banner on %s when archive is populated with zero review items and moves span to footer',
    async (_label, path) => {
      const { container } = mountApp(path, { review: 0 });
      const footer = await screen.findByRole('contentinfo');
      await waitFor(() =>
        expect(footer).toHaveTextContent(
          'Archive records span 2024-01-01 to 2026-06-15 (UTC).',
        ),
      );
      expect(container.querySelector('.coverage-banner')).toBeNull();
    },
  );

  it('shows the top coverage banner with Manage data outside Your data when records need review', async () => {
    const { container } = mountApp('/?tab=explore&section=chapters', {
      review: 3,
    });
    expect(
      await screen.findByText(
        /3 ambiguous records are excluded pending reconciliation/,
      ),
    ).toBeInTheDocument();
    const banner = container.querySelector('.coverage-banner');
    expect(banner).not.toBeNull();
    expect(
      within(banner as HTMLElement).getByRole('button', {
        name: 'Manage data',
      }),
    ).toBeVisible();
  });

  it('omits the redundant Manage data button when the coverage banner appears inside Your data', async () => {
    const { container } = mountApp('/?tab=data&section=coverage', {
      review: 3,
    });
    expect(
      await screen.findByText(
        /3 ambiguous records are excluded pending reconciliation/,
      ),
    ).toBeInTheDocument();
    const banner = container.querySelector('.coverage-banner');
    expect(banner).not.toBeNull();
    expect(
      within(banner as HTMLElement).queryByRole('button', {
        name: 'Manage data',
      }),
    ).toBeNull();
  });
});
