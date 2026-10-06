import { afterEach, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../../src/App';
import { Overview } from '../../src/components/Overview';
import { Explore } from '../../src/components/Explore';
import { report } from './fixtures/report';

const clients: QueryClient[] = [];
function mount(element = <App />) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(client);
  return render(
    <QueryClientProvider client={client}>{element}</QueryClientProvider>,
  );
}
function mockArchive() {
  const fetcher = vi.fn(
    async (url: string) =>
      new Response(
        JSON.stringify(
          url === '/api/session'
            ? { authenticated: true }
            : url.includes('/analytics/revision')
              ? { revision: 1 }
              : report,
        ),
      ),
  );
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}
afterEach(() => {
  cleanup();
  clients.forEach((client) => client.clear());
  clients.length = 0;
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, '', '/');
});

it('shows unknown duration honestly and lets hourly inspection work without playback', () => {
  mount(<Overview report={report} />);
  const metrics = screen.getByLabelText('Selected listening summary');
  expect(within(metrics).getByText('Unknown')).toBeInTheDocument();
  expect(screen.getByText(/Album names aren’t available/)).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Play', exact: true }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Replay', exact: true }),
  ).not.toBeInTheDocument();
  const peak = screen.getByRole('button', {
    name: '21:00 · 9 recorded events',
  });
  expect(peak).toHaveAttribute('aria-pressed', 'true');
  const morning = screen.getByRole('button', {
    name: '08:00 · 3 recorded events',
  });
  fireEvent.click(morning);
  expect(morning).toHaveAttribute('aria-pressed', 'true');
  expect(peak).toHaveAttribute('aria-pressed', 'false');
});

// re-enabled in Task 10
it.skip('opens the artist rankings from Overview and restores sections through browser history', async () => {
  mockArchive();
  mount();
  fireEvent.click(
    await screen.findByRole(
      'button',
      { name: 'All artists' },
      { timeout: 4000 },
    ),
  );
  expect(
    await screen.findByRole('heading', { name: 'Your most recorded artists' }),
  ).toBeInTheDocument();
  expect(window.location.search).toBe('?tab=rankings&kind=artists');
  await act(async () => {
    history.back();
  });
  await waitFor(() =>
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Overview',
    ),
  );
  await act(async () => {
    history.forward();
  });
  await screen.findByRole('heading', { name: 'Your most recorded artists' });
  expect(
    screen.getByRole('button', { name: 'artists', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
});

// re-enabled in Task 10
it.skip('falls back from an unknown old tab and keeps the More menu dismissible', async () => {
  history.replaceState(null, '', '/?tab=missing');
  mockArchive();
  mount();
  expect(
    await screen.findByRole('heading', { name: 'Overview', level: 1 }),
  ).toBeInTheDocument();
  expect(document.title).toBe('Music Stats — Overview');
  const more = screen.getByRole('button', { name: 'More sections' });
  fireEvent.click(more);
  expect(more).toHaveAttribute('aria-expanded', 'true');
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(more).toHaveAttribute('aria-expanded', 'false');
  expect(more).toHaveFocus();
  fireEvent.click(more);
  fireEvent.click(
    screen.getByRole('button', { name: 'On repeat', exact: true }),
  );
  await screen.findByRole('heading', { level: 1, name: 'On repeat' });
  expect(more).toHaveAttribute('aria-expanded', 'false');
});

it('loads Explore tools only when selected and preserves a chapter draft across switches', async () => {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return new Response(
        JSON.stringify(
          url === '/api/chapters'
            ? { chapters: [] }
            : { earlier: {}, later: {}, leaders: [] },
        ),
      );
    }),
  );
  function ControlledExplore() {
    const [section, setSection] = useState('compare');
    return (
      <Explore
        report={report}
        query="timezone=UTC"
        section={section}
        month=""
        onSection={setSection}
      />
    );
  }
  mount(<ControlledExplore />);
  await screen.findByText('Artists that changed most');
  expect(
    screen.queryByRole('button', { name: 'Coverage calendar' }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Habits' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Stories' })).toBeInTheDocument();
  expect(calls.some((url) => url.includes('listening-stories'))).toBe(false);
  expect(calls.some((url) => url.includes('chapters'))).toBe(false);
  expect(
    screen.queryByRole('button', { name: 'Listening stories' }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Life chapters' }));
  await screen.findByText(/No chapters yet/);
  fireEvent.change(screen.getByLabelText('Chapter name'), {
    target: { value: 'A new city' },
  });
  fireEvent.change(screen.getByLabelText('Private note'), {
    target: { value: 'Keep this draft' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Compare eras' }));
  fireEvent.click(screen.getByRole('button', { name: 'Life chapters' }));
  expect(screen.getByLabelText('Chapter name')).toHaveValue('A new city');
  expect(screen.getByLabelText('Private note')).toHaveValue('Keep this draft');
});
