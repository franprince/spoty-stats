import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import '@testing-library/jest-dom/vitest';
import { SectionRail } from '../../src/components/SectionRail';
import { Dialog } from '../../src/components/ui';
import { navigation } from '../../src/navigation';
import {
  defaultCoverage,
  defaultRevision,
  mountApp as renderApp,
} from './fixtures/app-harness';
import { threeYearCoverage } from './fixtures/explore';
import { report } from './fixtures/report';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, '', '/');
});

function mountApp(path: string, { review = 0 }: { review?: number } = {}) {
  const coverage = { ...defaultCoverage, review };
  return renderApp({
    path,
    revision: { ...defaultRevision, review },
    responder: (input) => {
      if (input === '/api/archive') return { coverage };
      if (input.startsWith('/api/report'))
        return {
          ...report,
          coverage: { ...report.coverage, ...coverage },
        };
      if (input.startsWith('/api/rankings'))
        return {
          kind: 'tracks',
          total: 0,
          offset: 0,
          limit: 50,
          items: [],
        };
      if (input.startsWith('/api/chapters')) return { chapters: [] };
      if (input.startsWith('/api/explore/coverage')) return threeYearCoverage();
      return {};
    },
  });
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

    await user.click(within(nav).getByRole('link', { name: 'Habits' }));
    expect(onSelect).toHaveBeenCalledWith('habits');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('renders canonical section hrefs and bypasses modified or middle clicks without collapsing or selecting', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const explore = navigation.find((item) => item.id === 'explore')!;
    render(
      <SectionRail
        destination={explore}
        section="chapters"
        hrefForSection={(id) => `?tab=explore&section=${id}&range=28d`}
        onSelect={onSelect}
      />,
    );

    const toggle = screen.getByRole('button', {
      name: 'Explore sections: Life chapters',
    });
    const nav = screen.getByRole('navigation', { name: 'Explore sections' });
    await user.click(toggle);
    expect(nav).toHaveAttribute('data-open', 'true');

    const chapters = within(nav).getByRole('link', { name: 'Life chapters' });
    expect(chapters).toHaveAttribute(
      'href',
      '?tab=explore&section=chapters&range=28d',
    );
    expect(chapters).toHaveAttribute('aria-current', 'page');

    const habits = within(nav).getByRole('link', { name: 'Habits' });
    expect(habits).toHaveAttribute(
      'href',
      '?tab=explore&section=habits&range=28d',
    );
    expect(habits).not.toHaveAttribute('aria-current');

    const handled: boolean[] = [];
    const watch = (event: MouseEvent) => {
      handled.push(event.defaultPrevented);
      event.preventDefault();
    };
    document.addEventListener('click', watch);
    try {
      for (const key of ['Control', 'Meta', 'Shift', 'Alt']) {
        await user.keyboard(`{${key}>}`);
        await user.click(habits);
        await user.keyboard(`{/${key}}`);
      }
      await user.pointer({ keys: '[MouseMiddle]', target: habits });
    } finally {
      document.removeEventListener('click', watch);
    }

    expect(handled).toEqual([false, false, false, false]);
    expect(onSelect).not.toHaveBeenCalled();
    expect(nav).toHaveAttribute('data-open', 'true');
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
    const habits = within(nav).getByRole('link', { name: 'Habits' });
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
    const favoritesNav = screen.getByRole('link', { name: 'Favorites' });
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
          'Archive records span Jan 1, 2024 to Jun 15, 2026 (UTC).',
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

  it('groups the Explore scope cue and Manage data inside coverage-banner-actions', async () => {
    const { container } = mountApp('/?tab=explore&section=compare', {
      review: 0,
    });
    await waitFor(() =>
      expect(container.querySelector('.coverage-banner')).not.toBeNull(),
    );
    const banner = container.querySelector('.coverage-banner') as HTMLElement;
    const text = banner.querySelector('.coverage-banner-text');
    const actions = banner.querySelector(
      '.coverage-banner-actions',
    ) as HTMLElement | null;

    expect(text).not.toBeNull();
    expect(text).toHaveTextContent(
      'Archive records span Jan 1, 2024 to Jun 15, 2026 (UTC).',
    );
    expect(actions).not.toBeNull();
    expect(actions?.querySelector('.coverage-banner-scope')).toHaveTextContent(
      'Own dates',
    );
    expect(
      within(actions as HTMLElement).getByRole('button', {
        name: 'Manage data',
      }),
    ).toBeVisible();
  });

  it('groups the Favorites scope cue and Manage data inside coverage-banner-actions', async () => {
    const { container } = mountApp('/?tab=favorites&section=on-repeat', {
      review: 0,
    });
    await waitFor(() =>
      expect(container.querySelector('.coverage-banner')).not.toBeNull(),
    );
    const banner = container.querySelector('.coverage-banner') as HTMLElement;
    const actions = banner.querySelector(
      '.coverage-banner-actions',
    ) as HTMLElement | null;

    expect(banner.querySelector('.coverage-banner-text')).not.toBeNull();
    expect(actions).not.toBeNull();
    expect(actions?.querySelector('.coverage-banner-scope')).toHaveTextContent(
      'Follows header period',
    );
    expect(
      within(actions as HTMLElement).getByRole('button', {
        name: 'Manage data',
      }),
    ).toBeVisible();
  });
});
