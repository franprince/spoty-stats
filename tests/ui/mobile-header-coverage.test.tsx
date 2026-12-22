import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import '@testing-library/jest-dom/vitest';
import { QueryClientProvider } from '@tanstack/react-query';
import App from '../../src/App';
import { SectionRail } from '../../src/components/SectionRail';
import { Dialog } from '../../src/components/ui';
import { navigation } from '../../src/navigation';
import { createQueryClient, json } from './fixtures/app-harness';
import { report } from './fixtures/report';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, '', '/');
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
          year: 2026,
          days: [{ day: '2026-06-15', total: 2, sources: { extended: 2 } }],
          yearSummaries: [
            {
              year: 2024,
              onTape: 366,
              recorded: 0,
              records: 0,
              monthOnTape: [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31],
              monthRecorded: Array(12).fill(0),
              gapCount: 1,
              longestGap: { from: '2024-01-02', to: '2024-12-31', days: 365 },
            },
            {
              year: 2025,
              onTape: 365,
              recorded: 0,
              records: 0,
              monthOnTape: [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31],
              monthRecorded: Array(12).fill(0),
              gapCount: 1,
              longestGap: { from: '2025-01-01', to: '2025-12-31', days: 365 },
            },
            {
              year: 2026,
              onTape: 166,
              recorded: 1,
              records: 2,
              monthOnTape: [31, 28, 31, 30, 31, 15, 0, 0, 0, 0, 0, 0],
              monthRecorded: [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0],
              gapCount: 1,
              longestGap: { from: '2026-01-01', to: '2026-06-14', days: 165 },
            },
          ],
        });
      return json({});
    }),
  );
  const client = createQueryClient();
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

  it('dismisses on outside pointerdown without stealing focus and restores focus on Escape', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const explore = navigation.find((item) => item.id === 'explore')!;
    render(
      <div>
        <SectionRail
          destination={explore}
          section="chapters"
          onSelect={onSelect}
        />
        <button type="button">Outside control</button>
      </div>,
    );

    const toggle = screen.getByRole('button', {
      name: 'Explore sections: Life chapters',
    });
    const nav = screen.getByRole('navigation', { name: 'Explore sections' });
    const outside = screen.getByRole('button', { name: 'Outside control' });

    // Open and dismiss via Escape: focus returns to the toggle button.
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(nav).toHaveAttribute('data-open', 'true');

    outside.focus();
    await user.keyboard('{Escape}');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(nav).toHaveAttribute('data-open', 'false');
    expect(toggle).toHaveFocus();

    // Open and toggle closed via the toggle button itself (pointerdown must not close-then-reopen).
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(nav).toHaveAttribute('data-open', 'false');

    // Open and dismiss via outside pointer tap: focus stays on the tapped control.
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await user.click(outside);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(nav).toHaveAttribute('data-open', 'false');
    expect(outside).toHaveFocus();

    // Desktop section click while collapsed must not focus the hidden toggle button.
    const habits = within(nav).getByRole('button', { name: 'Habits' });
    await user.click(habits);
    expect(onSelect).toHaveBeenCalledWith('habits');
    expect(toggle).not.toHaveFocus();
  });
});

describe('SectionRail under a dialog', () => {
  it('leaves the sections menu open when Escape or a tap belongs to a dialog above it', async () => {
    const user = userEvent.setup();
    const explore = navigation.find((item) => item.id === 'explore')!;
    function WithDialog() {
      const [details, setDetails] = useState(false);
      return (
        <>
          <SectionRail
            destination={explore}
            section="chapters"
            onSelect={vi.fn()}
          />
          <button type="button" onClick={() => setDetails(true)}>
            Artist details
          </button>
          {details && (
            <Dialog label="Artist details" onClose={() => setDetails(false)}>
              <p>Artist</p>
            </Dialog>
          )}
        </>
      );
    }
    render(<WithDialog />);
    const toggle = screen.getByRole('button', {
      name: 'Explore sections: Life chapters',
    });
    const nav = screen.getByRole('navigation', { name: 'Explore sections' });
    await user.click(toggle);
    expect(nav).toHaveAttribute('data-open', 'true');

    // Open the dialog from the keyboard, as a tap outside would close the menu.
    screen.getByRole('button', { name: 'Artist details' }).focus();
    await user.keyboard('{Enter}');
    const dialog = screen.getByRole('dialog', { name: 'Artist details' });
    // A tap inside the dialog drops focus to the body; neither it nor an
    // Escape from there (the native dialog cancel) touches the menu.
    await user.click(within(dialog).getByText('Artist'));
    expect(nav).toHaveAttribute('data-open', 'true');
    await user.keyboard('{Escape}');
    expect(nav).toHaveAttribute('data-open', 'true');

    // Escape inside the dialog closes only the dialog.
    within(dialog).getByRole('button', { name: 'Close' }).focus();
    await user.keyboard('{Escape}');
    expect(
      screen.queryByRole('dialog', { name: 'Artist details' }),
    ).not.toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(nav).toHaveAttribute('data-open', 'true');
    expect(toggle).not.toHaveFocus();

    // With the dialog gone, Escape closes the menu as before.
    await user.keyboard('{Escape}');
    expect(nav).toHaveAttribute('data-open', 'false');
    expect(toggle).toHaveFocus();
  });
});

describe('header panel mutual exclusion', () => {
  it('closes SectionRail and PeriodControl mutually on pointer taps and outside clicks', async () => {
    const user = userEvent.setup();
    mountApp('/?tab=explore&section=chapters');

    const sectionsToggle = await screen.findByRole('button', {
      name: 'Explore sections: Life chapters',
    });
    const sectionsNav = screen.getByRole('navigation', {
      name: 'Explore sections',
    });
    const periodToggle = await screen.findByRole('button', {
      name: /^Period and filters:/,
    });

    await user.click(sectionsToggle);
    expect(sectionsToggle).toHaveAttribute('aria-expanded', 'true');
    expect(sectionsNav).toHaveAttribute('data-open', 'true');
    expect(periodToggle).toHaveAttribute('aria-expanded', 'false');

    // Tapping PeriodControl closes SectionRail and opens PeriodControl without stealing focus.
    await user.click(periodToggle);
    expect(sectionsToggle).toHaveAttribute('aria-expanded', 'false');
    expect(sectionsNav).toHaveAttribute('data-open', 'false');
    expect(periodToggle).toHaveAttribute('aria-expanded', 'true');
    expect(periodToggle).toHaveFocus();

    // Tapping SectionRail closes PeriodControl and opens SectionRail.
    await user.click(sectionsToggle);
    expect(periodToggle).toHaveAttribute('aria-expanded', 'false');
    expect(sectionsToggle).toHaveAttribute('aria-expanded', 'true');
    expect(sectionsNav).toHaveAttribute('data-open', 'true');

    // Tapping outside dismisses SectionRail.
    await user.pointer({
      keys: '[MouseLeft]',
      target: screen.getByRole('heading', { level: 1, name: 'Life chapters' }),
    });
    expect(sectionsToggle).toHaveAttribute('aria-expanded', 'false');
    expect(sectionsNav).toHaveAttribute('data-open', 'false');
  });

  it('closes SectionRail and PeriodControl mutually on keyboard activation and resets on destination change', async () => {
    const user = userEvent.setup();
    mountApp('/?tab=explore&section=chapters');

    const sectionsToggle = await screen.findByRole('button', {
      name: 'Explore sections: Life chapters',
    });
    const sectionsNav = screen.getByRole('navigation', {
      name: 'Explore sections',
    });
    const periodToggle = await screen.findByRole('button', {
      name: /^Period and filters:/,
    });

    sectionsToggle.focus();
    await user.keyboard('{Enter}');
    expect(sectionsToggle).toHaveAttribute('aria-expanded', 'true');
    expect(sectionsNav).toHaveAttribute('data-open', 'true');
    expect(periodToggle).toHaveAttribute('aria-expanded', 'false');

    // Keyboard activation of PeriodControl closes SectionRail.
    periodToggle.focus();
    await user.keyboard('{Enter}');
    expect(sectionsToggle).toHaveAttribute('aria-expanded', 'false');
    expect(sectionsNav).toHaveAttribute('data-open', 'false');
    expect(periodToggle).toHaveAttribute('aria-expanded', 'true');

    // Keyboard activation of SectionRail closes PeriodControl.
    sectionsToggle.focus();
    await user.keyboard(' ');
    expect(periodToggle).toHaveAttribute('aria-expanded', 'false');
    expect(sectionsToggle).toHaveAttribute('aria-expanded', 'true');
    expect(sectionsNav).toHaveAttribute('data-open', 'true');

    // Destination change via keyboard resets open panel state.
    const favoritesNav = screen.getByRole('button', { name: 'Favorites' });
    favoritesNav.focus();
    await user.keyboard('{Enter}');

    const favoritesSectionsToggle = await screen.findByRole('button', {
      name: /^Favorites sections:/,
    });
    expect(favoritesSectionsToggle).toHaveAttribute('aria-expanded', 'false');
    expect(
      screen.getByRole('navigation', { name: 'Favorites sections' }),
    ).toHaveAttribute('data-open', 'false');
  });
});

describe('coverage line', () => {
  it.each([
    ['Favorites -> On repeat', '/?tab=favorites&section=on-repeat'],
    ['Explore -> Life chapters', '/?tab=explore&section=chapters'],
  ])(
    'keeps the archive span and Manage data at the top of %s, not in the footer',
    async (_label, path) => {
      const { container } = mountApp(path, { review: 0 });
      await waitFor(() =>
        expect(container.querySelector('.coverage-banner')).not.toBeNull(),
      );
      const banner = container.querySelector('.coverage-banner') as HTMLElement;
      await waitFor(() =>
        expect(banner).toHaveTextContent(
          'Archive records span 2024-01-01 to 2026-06-15 (UTC).',
        ),
      );
      expect(
        within(banner).getByRole('button', { name: 'Manage data' }),
      ).toBeVisible();
      expect(screen.getByRole('contentinfo')).not.toHaveTextContent(
        'Archive records span',
      );
    },
  );

  it('shows pending review records in the top coverage line', async () => {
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
});
