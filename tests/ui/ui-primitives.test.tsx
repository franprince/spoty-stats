import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, StrictMode, useRef, useState } from 'react';
import { Library } from 'lucide-react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Chips,
  DateSwapButton,
  Dialog,
  Empty,
  Field,
  IconButton,
  InlineConfirm,
  InlineError,
  Input,
  Metric,
  Notice,
  PageHeading,
  Panel,
  PanelHeading,
  SearchField,
  Table,
  Tabs,
  useFocusOnTransition,
} from '../../src/components/ui';
import { restoreDialog, stubDialog } from './fixtures/dialog';
import { stubResizeObserver } from './fixtures/observer';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  restoreDialog();
});

const SECTIONS = [
  { id: 'compare', label: 'Compare eras', hint: 'See what changed' },
  { id: 'habits', label: 'Habits' },
  { id: 'stories', label: 'Stories' },
];

function TabsExample({ start = 'compare' }: { start?: string }) {
  const [current, setCurrent] = useState(start);
  return (
    <Tabs
      label="Explore sections"
      items={SECTIONS}
      current={current}
      onSelect={setCurrent}
    />
  );
}

it('names the section once and keeps its record decorative', () => {
  render(
    <PageHeading
      icon={Library}
      title="Library"
      eyebrow="Your data"
      line="See it."
      compact
    />,
  );
  const heading = screen.getByRole('heading', { level: 1 });
  expect(heading).toHaveAccessibleName('Library');
  expect(screen.getByText('Your data')).toAppearBefore(heading);
  expect(screen.getByText('See it.')).toBeVisible();
  const banner = screen.getByRole('banner');
  expect(banner).toHaveClass('ui-orbit-compact');
  expect(banner.querySelector('.ui-orbit-vinyl')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
});

it('keeps a quiet title accessible without drawing another record', () => {
  render(<PageHeading icon={Library} title="Top lists" quiet />);
  expect(screen.getByRole('heading', { level: 1 })).toHaveAccessibleName(
    'Top lists',
  );
  const banner = screen.getByRole('banner');
  expect(banner).toHaveClass('sr-only');
  expect(banner.querySelector('.ui-orbit-vinyl')).toBeNull();
});

it('Tabs marks the current tab and selects another on click', async () => {
  const user = userEvent.setup();
  render(<TabsExample />);
  const row = screen.getByRole('tablist', { name: 'Explore sections' });
  expect(row).toHaveAttribute('aria-orientation', 'horizontal');
  const tabs = within(row).getAllByRole('tab');
  expect(tabs.map((tab) => tab.textContent)).toEqual([
    'Compare eras',
    'Habits',
    'Stories',
  ]);
  expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
  expect(tabs[0]).toHaveAttribute('tabindex', '0');
  expect(tabs[0]).toHaveAttribute('title', 'See what changed');
  expect(tabs[0]).not.toHaveAttribute('aria-current');
  expect(tabs[0]).not.toHaveAttribute('aria-controls');
  expect(tabs[1]).toHaveAttribute('aria-selected', 'false');
  expect(tabs[1]).toHaveAttribute('tabindex', '-1');
  expect(tabs[2]).toHaveAttribute('aria-selected', 'false');
  expect(tabs[2]).toHaveAttribute('tabindex', '-1');
  await user.click(screen.getByRole('tab', { name: 'Stories' }));
  expect(screen.getByRole('tab', { name: 'Stories' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  expect(screen.getByRole('tab', { name: 'Stories' })).toHaveAttribute(
    'tabindex',
    '0',
  );
  expect(tabs[0]).toHaveAttribute('aria-selected', 'false');
  expect(tabs[0]).toHaveAttribute('tabindex', '-1');
});

it('Tabs uses roving tabIndex and Arrow/Home/End keyboard navigation with wrapping', async () => {
  const user = userEvent.setup();
  render(
    <>
      <TabsExample />
      <button type="button">After tabs</button>
    </>,
  );
  const compare = screen.getByRole('tab', { name: 'Compare eras' });
  const habits = screen.getByRole('tab', { name: 'Habits' });
  const stories = screen.getByRole('tab', { name: 'Stories' });

  await user.tab();
  expect(compare).toHaveFocus();

  await user.keyboard('{ArrowRight}');
  expect(habits).toHaveFocus();
  expect(habits).toHaveAttribute('aria-selected', 'true');
  expect(habits).toHaveAttribute('tabindex', '0');
  expect(compare).toHaveAttribute('tabindex', '-1');

  await user.keyboard('{ArrowRight}');
  expect(stories).toHaveFocus();
  expect(stories).toHaveAttribute('aria-selected', 'true');

  // ArrowRight wraps from last tab to first.
  await user.keyboard('{ArrowRight}');
  expect(compare).toHaveFocus();
  expect(compare).toHaveAttribute('aria-selected', 'true');

  // ArrowLeft wraps from first tab to last.
  await user.keyboard('{ArrowLeft}');
  expect(stories).toHaveFocus();
  expect(stories).toHaveAttribute('aria-selected', 'true');

  // Home jumps to first tab; End jumps to last tab.
  await user.keyboard('{Home}');
  expect(compare).toHaveFocus();
  expect(compare).toHaveAttribute('aria-selected', 'true');

  await user.keyboard('{End}');
  expect(stories).toHaveFocus();
  expect(stories).toHaveAttribute('aria-selected', 'true');

  // Tab exits the tablist directly to the next focusable control.
  await user.tab();
  expect(screen.getByRole('button', { name: 'After tabs' })).toHaveFocus();
});

it.each([
  ['Alt', '{Alt>}{ArrowLeft}{/Alt}', 'ArrowLeft'],
  ['Ctrl', '{Control>}{Home}{/Control}', 'Home'],
  ['Meta', '{Meta>}{End}{/Meta}', 'End'],
])(
  'Tabs leaves %s-modified navigation keys to the browser without changing focus or selection',
  async (_modifier, sequence, key) => {
    const user = userEvent.setup();
    render(<TabsExample start="habits" />);
    const habits = screen.getByRole('tab', { name: 'Habits' });
    const stories = screen.getByRole('tab', { name: 'Stories' });

    await user.tab();
    expect(habits).toHaveFocus();

    const prevented: [string, boolean][] = [];
    const watch = (event: KeyboardEvent) => {
      if (event.key === key || event.key === 'ArrowRight') {
        prevented.push([event.key, event.defaultPrevented]);
      }
    };
    document.addEventListener('keydown', watch);
    try {
      await user.keyboard(sequence);
      expect(habits).toHaveFocus();
      expect(habits).toHaveAttribute('aria-selected', 'true');

      // Unmodified ArrowRight still navigates and cancels default action.
      await user.keyboard('{ArrowRight}');
      expect(stories).toHaveFocus();
      expect(stories).toHaveAttribute('aria-selected', 'true');
    } finally {
      document.removeEventListener('keydown', watch);
    }

    expect(prevented).toEqual([
      [key, false],
      ['ArrowRight', true],
    ]);
  },
);

it('Tabs wires optional tab and panel IDs and handles unmatched current or single-item lists', async () => {
  const user = userEvent.setup();
  const onSelect = vi.fn();
  const { rerender } = render(
    <Tabs
      label="Sections"
      items={SECTIONS}
      current="missing"
      tabId={(id) => `tab-${id}`}
      panelId={(id) => `panel-${id}`}
      onSelect={onSelect}
    />,
  );
  const tabs = screen.getAllByRole('tab');
  expect(tabs[0]).toHaveAttribute('id', 'tab-compare');
  expect(tabs[0]).toHaveAttribute('aria-controls', 'panel-compare');
  // Unmatched current leaves tabIndex={0} on the first tab so it stays reachable.
  expect(tabs[0]).toHaveAttribute('tabindex', '0');
  expect(tabs[0]).toHaveAttribute('aria-selected', 'false');
  expect(tabs[1]).toHaveAttribute('tabindex', '-1');

  // Single-item tablist ignores arrow keys.
  rerender(
    <Tabs
      label="Single"
      items={[SECTIONS[0]]}
      current="compare"
      onSelect={onSelect}
    />,
  );
  const only = screen.getByRole('tab', { name: 'Compare eras' });
  only.focus();
  await user.keyboard('{ArrowRight}{ArrowLeft}{Home}{End}');
  expect(onSelect).not.toHaveBeenCalled();
});

it('Tabs scrolls its own row, not the page, to show a current tab that is off screen', () => {
  const scrollTo = vi.fn();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLElement) {
      const box = (left: number, width: number) =>
        ({ left, right: left + width, width, top: 0, bottom: 44 }) as DOMRect;
      if (this.getAttribute('role') === 'tablist') return box(16, 344);
      // The last tab starts far to the right of the row's 344px window.
      return this.textContent === 'Stories' ? box(756, 47) : box(16, 110);
    },
  );
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
    configurable: true,
    value: scrollTo,
  });
  const pageScroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  try {
    render(<TabsExample start="stories" />);
    // 756 - 16 from the row's edge, centred in what is left of 344px.
    expect(scrollTo).toHaveBeenCalledWith({ left: 740 - (344 - 47) / 2 });
    expect(pageScroll).not.toHaveBeenCalled();
  } finally {
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo');
  }
});

it('Tabs leaves the row alone when the current tab is already in view', () => {
  const scrollTo = vi.fn();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLElement) {
      const box = (left: number, width: number) =>
        ({ left, right: left + width, width, top: 0, bottom: 44 }) as DOMRect;
      return this.getAttribute('role') === 'tablist'
        ? box(16, 344)
        : box(16, 110);
    },
  );
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
    configurable: true,
    value: scrollTo,
  });
  try {
    render(<TabsExample />);
    expect(scrollTo).not.toHaveBeenCalled();
  } finally {
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo');
  }
});

it('Tabs fades the edge that hides more tabs', () => {
  const ro = stubResizeObserver();
  render(<TabsExample />);
  const row = screen.getByRole('tablist', { name: 'Explore sections' });
  const measure = (scrollLeft: number) => {
    Object.defineProperties(row, {
      scrollLeft: { configurable: true, value: scrollLeft },
      clientWidth: { configurable: true, value: 344 },
      scrollWidth: { configurable: true, value: 803 },
    });
    ro.trigger();
  };
  measure(0);
  expect(row).not.toHaveAttribute('data-more-start');
  expect(row).toHaveAttribute('data-more-end');
  measure(200);
  expect(row).toHaveAttribute('data-more-start');
  expect(row).toHaveAttribute('data-more-end');
  measure(459);
  expect(row).toHaveAttribute('data-more-start');
  expect(row).not.toHaveAttribute('data-more-end');
});

it('Button never submits a form unless asked, and shows its variant', async () => {
  const user = userEvent.setup();
  const submit = vi.fn((event: React.SubmitEvent<HTMLFormElement>) =>
    event.preventDefault(),
  );
  render(
    <form onSubmit={submit}>
      <Button>Manage data</Button>
      <Button variant="primary" type="submit">
        Open archive
      </Button>
    </form>,
  );
  await user.click(screen.getByRole('button', { name: 'Manage data' }));
  expect(submit).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Open archive' }));
  expect(submit).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Open archive' })).toHaveClass(
    'ui-button',
    'is-primary',
  );
});

it('IconButton is named by its label', () => {
  render(
    <IconButton label="Play as story">
      <svg aria-hidden="true" />
    </IconButton>,
  );
  expect(
    screen.getByRole('button', { name: 'Play as story' }),
  ).toBeInTheDocument();
});

it('Field labels its control and announces an error', async () => {
  const user = userEvent.setup();
  render(
    <Field label="Archive password" error="Wrong password.">
      <Input type="password" />
    </Field>,
  );
  await user.type(screen.getByLabelText(/Archive password/), 'abc');
  expect(screen.getByLabelText(/Archive password/)).toHaveValue('abc');
  expect(screen.getByRole('alert')).toHaveTextContent('Wrong password.');
});

it('Field supports explicit htmlFor, errorId, and polite live errors without wrapping the control', () => {
  const { container } = render(
    <Field
      label="Video title"
      htmlFor="video-title"
      error="Enter a video title."
      errorId="video-title-error"
      errorLive="polite"
    >
      <Input
        id="video-title"
        aria-invalid={true}
        aria-describedby="video-title-error"
      />
    </Field>,
  );
  expect(container.querySelector('div.ui-field')).toBeInTheDocument();
  const input = screen.getByLabelText('Video title');
  expect(input).toHaveClass('ui-input');
  expect(input).toHaveAccessibleDescription('Enter a video title.');
  const errorEl = screen.getByText('Enter a video title.');
  expect(errorEl).toHaveAttribute('id', 'video-title-error');
  expect(errorEl).toHaveAttribute('aria-live', 'polite');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('Checkbox ticks from its label', async () => {
  const user = userEvent.setup();
  render(<Checkbox label="New observations only" />);
  const box = screen.getByRole('checkbox', { name: 'New observations only' });
  await user.click(screen.getByText('New observations only'));
  expect(box).toBeChecked();
});

it('SearchField associates sibling label, keeps clear button outside label, clears value, and restores focus', async () => {
  const user = userEvent.setup();
  function SearchFieldExample() {
    const [value, setValue] = useState('');
    return (
      <SearchField
        label="Search archive"
        placeholder="Song or artist"
        value={value}
        onChange={setValue}
      />
    );
  }
  const { container } = render(<SearchFieldExample />);
  const wrapper = container.querySelector('div.ui-search');
  expect(wrapper).toBeInTheDocument();
  const label = wrapper?.querySelector('label');
  const input = screen.getByRole('textbox', { name: 'Search archive' });
  expect(label).toHaveAttribute('for', input.id);
  expect(label?.querySelector('input')).toBeNull();
  expect(label?.querySelector('button')).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Clear search' }),
  ).not.toBeInTheDocument();

  await user.type(input, 'daft');
  expect(input).toHaveValue('daft');
  expect(input).toHaveAccessibleName('Search archive');

  const clearBtn = screen.getByRole('button', { name: 'Clear search' });
  expect(clearBtn).toHaveClass('ui-search-clear');
  expect(label?.contains(clearBtn)).toBe(false);

  await user.click(clearBtn);
  expect(input).toHaveValue('');
  expect(input).toHaveFocus();
  expect(
    screen.queryByRole('button', { name: 'Clear search' }),
  ).not.toBeInTheDocument();
});

it('Chips says which chip is chosen', async () => {
  const user = userEvent.setup();
  function Period() {
    const [chosen, setChosen] = useState('All history');
    return (
      <Chips label="Period">
        {['All history', '28 days'].map((name) => (
          <Chip
            key={name}
            selected={chosen === name}
            onClick={() => setChosen(name)}
          >
            {name}
          </Chip>
        ))}
      </Chips>
    );
  }
  render(<Period />);
  const group = screen.getByRole('group', { name: 'Period' });
  await user.click(within(group).getByRole('button', { name: '28 days' }));
  expect(
    within(group).getByRole('button', { name: '28 days' }),
  ).toHaveAttribute('aria-pressed', 'true');
  expect(
    within(group).getByRole('button', { name: 'All history' }),
  ).toHaveAttribute('aria-pressed', 'false');
});

it('Table sits in a named region a keyboard can scroll', async () => {
  const user = userEvent.setup();
  render(
    <Table label="Top songs">
      <tbody>
        <tr>
          <td>Second Summer</td>
        </tr>
      </tbody>
    </Table>,
  );
  const region = screen.getByRole('region', { name: 'Top songs' });
  expect(within(region).getByRole('table')).toBeInTheDocument();
  await user.tab();
  expect(region).toHaveFocus();
});

it('Panel, Empty, Notice and Metric carry their roles and text', () => {
  render(
    <>
      <Panel aria-labelledby="add">
        <PanelHeading id="add" kicker="Your data" title="Add your history" />
      </Panel>
      <Empty
        title="No listening events"
        action={<Button>Open your data</Button>}
      >
        Choose all recorded history.
      </Empty>
      <Notice>Choose a valid start and end date.</Notice>
      <Notice tone="error">The report could not be loaded.</Notice>
      <Metric label="Counted listens" value="11,614" note="all history" />
    </>,
  );
  expect(screen.getByRole('region', { name: 'Add your history' })).toHaveClass(
    'ui-panel',
  );
  expect(
    screen.getByRole('heading', { level: 2, name: 'No listening events' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('Choose a valid');
  expect(screen.getByRole('alert')).toHaveTextContent('could not be loaded');
  expect(screen.getByText('11,614')).toBeInTheDocument();
});

it('Panel and Card forward refs to their rendered DOM elements', () => {
  const panelRef = createRef<HTMLElement>();
  const cardRef = createRef<HTMLDivElement>();
  render(
    <Panel ref={panelRef} aria-label="Listening summary">
      <Card ref={cardRef}>Top song</Card>
    </Panel>,
  );
  const panel = screen.getByRole('region', { name: 'Listening summary' });
  expect(panelRef.current).toBe(panel);
  expect(panelRef.current?.tagName).toBe('SECTION');
  expect(cardRef.current).toBeInstanceOf(HTMLDivElement);
  expect(cardRef.current).toHaveClass('ui-card');
  expect(cardRef.current).toHaveTextContent('Top song');
});

it('InlineError renders role=alert with retry and dismiss actions', async () => {
  const user = userEvent.setup();
  const onRetry = vi.fn();
  const onDismiss = vi.fn();
  render(
    <InlineError
      title="Spotify request failed"
      message="Couldn't reach Spotify."
      onRetry={onRetry}
      onDismiss={onDismiss}
    />,
  );
  const alert = screen.getByRole('alert');
  expect(alert).toHaveTextContent('Spotify request failed');
  expect(alert).toHaveTextContent("Couldn't reach Spotify.");
  await user.click(within(alert).getByRole('button', { name: 'Try again' }));
  expect(onRetry).toHaveBeenCalledTimes(1);
  await user.click(within(alert).getByRole('button', { name: 'Dismiss' }));
  expect(onDismiss).toHaveBeenCalledTimes(1);
});

it('Dialog opens as a modal and reports every way out', async () => {
  const user = userEvent.setup();
  const { showModal } = stubDialog({ closeEvent: 'sync' });
  const trigger = document.createElement('button');
  trigger.textContent = 'Open song';
  document.body.append(trigger);
  trigger.focus();

  const onClose = vi.fn();
  const { container, rerender } = render(
    <Dialog labelledBy="song" onClose={onClose} closeLabel="Close details">
      <h2 id="song">Second Summer</h2>
    </Dialog>,
  );
  expect(showModal).toHaveBeenCalledTimes(1);
  const dialog = screen.getByRole('dialog', { name: 'Second Summer' });
  expect(dialog).toBeVisible();
  expect(dialog.parentElement).toBe(document.body);
  expect(container).not.toContainElement(dialog);
  const closeButton = screen.getByRole('button', { name: 'Close details' });
  expect(closeButton).toHaveAttribute('type', 'button');
  expect(closeButton.querySelector('svg')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  await user.click(closeButton);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(trigger).toHaveFocus();

  // A backdrop click leaves a plain dialog open (a stray click never
  // dismisses a prompt)...
  const onStrayClose = vi.fn();
  rerender(
    <Dialog
      key="stray"
      labelledBy="song"
      onClose={onStrayClose}
      closeLabel="Close details"
    >
      <h2 id="song">Second Summer</h2>
    </Dialog>,
  );
  await user.click(screen.getByRole('dialog', { name: 'Second Summer' }));
  expect(onStrayClose).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog', { name: 'Second Summer' })).toBeVisible();

  // ...and dismisses one that opts in, restoring focus.
  const onBackdropClose = vi.fn();
  trigger.focus();
  rerender(
    <Dialog
      key="backdrop"
      labelledBy="song"
      onClose={onBackdropClose}
      closeLabel="Close details"
      closeOnBackdrop
    >
      <h2 id="song">Second Summer</h2>
    </Dialog>,
  );
  await user.click(screen.getByRole('dialog', { name: 'Second Summer' }));
  expect(onBackdropClose).toHaveBeenCalledTimes(1);
  expect(trigger).toHaveFocus();

  // Escape dismisses consistently and restores focus.
  const onEscapeClose = vi.fn();
  trigger.focus();
  rerender(
    <Dialog
      key="escape"
      labelledBy="song"
      onClose={onEscapeClose}
      closeLabel="Close details"
    >
      <h2 id="song">Second Summer</h2>
    </Dialog>,
  );
  await user.keyboard('{Escape}');
  expect(onEscapeClose).toHaveBeenCalledTimes(1);
  expect(trigger).toHaveFocus();
  trigger.remove();
});

it('Dialog leaves an Escape a control inside already handled to that control', async () => {
  const user = userEvent.setup();
  stubDialog();
  const onClose = vi.fn();
  render(
    <Dialog labelledBy="song" onClose={onClose}>
      <h2 id="song">Second Summer</h2>
      <InlineConfirm
        triggerLabel="Exclude"
        prompt="Exclude this song?"
        confirmLabel="Exclude it"
        onConfirm={() => {}}
      />
    </Dialog>,
  );
  await user.click(screen.getByRole('button', { name: 'Exclude' }));
  expect(
    screen.getByRole('group', { name: 'Exclude this song?' }),
  ).toBeInTheDocument();

  // The first Escape only backs out of the confirmation.
  await user.keyboard('{Escape}');
  expect(
    screen.queryByRole('group', { name: 'Exclude this song?' }),
  ).not.toBeInTheDocument();
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog', { name: 'Second Summer' })).toBeVisible();

  // The next one, unhandled, closes the dialog.
  screen.getByRole('button', { name: 'Exclude' }).focus();
  await user.keyboard('{Escape}');
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('Dialog stays open when a combobox inside closes its list on Escape', async () => {
  const user = userEvent.setup();
  stubDialog();
  const onClose = vi.fn();
  const onListClose = vi.fn();
  render(
    <Dialog labelledBy="song" onClose={onClose}>
      <h2 id="song">Second Summer</h2>
      <input
        role="combobox"
        aria-label="Find an artist"
        aria-expanded="true"
        onKeyDown={(event) => {
          // Like SoundtrackExclusions: handled, default prevented, still bubbles.
          if (event.key === 'Escape') {
            event.preventDefault();
            onListClose();
          }
        }}
      />
    </Dialog>,
  );
  await user.click(screen.getByRole('combobox', { name: 'Find an artist' }));
  await user.keyboard('{Escape}');
  expect(onListClose).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
});

it('Dialog draws a header bar only for a header, never for null', () => {
  stubDialog();
  const { rerender } = render(
    <Dialog labelledBy="song" onClose={() => {}} header={null}>
      <h2 id="song">Second Summer</h2>
    </Dialog>,
  );
  const dialog = screen.getByRole('dialog', { name: 'Second Summer' });
  expect(dialog.querySelector('.ui-dialog-header')).toBeNull();
  rerender(
    <Dialog
      labelledBy="song"
      onClose={() => {}}
      header={<button type="button">Back</button>}
    >
      <h2 id="song">Second Summer</h2>
    </Dialog>,
  );
  const header = dialog.querySelector('.ui-dialog-header');
  expect(header).not.toBeNull();
  expect(
    within(header as HTMLElement).getByRole('button', { name: 'Back' }),
  ).toBeInTheDocument();
  expect(
    within(header as HTMLElement).getByRole('button', { name: 'Close' }),
  ).toBeInTheDocument();
});

it('Dialog keeps the round poster close button in its own row when asked', () => {
  stubDialog();
  render(
    <Dialog
      labelledBy="song"
      onClose={() => {}}
      closeLabel="Close details"
      floatingClose
    >
      <h2 id="song">Second Summer</h2>
    </Dialog>,
  );
  const close = screen.getByRole('button', { name: 'Close details' });
  expect(close).toHaveClass('ui-dialog-close-floating');
  expect(close).not.toHaveClass('is-icon');
  expect(close.parentElement).toHaveClass('ui-dialog-close-row');
  // The same 20px mark as before the dialogs shared one contract.
  expect(close.querySelector('svg')).toHaveAttribute('width', '20');
});

it('Dialog restores focus to its opener on programmatic unmount when still connected', () => {
  stubDialog();
  const trigger = document.createElement('button');
  trigger.textContent = 'Open song';
  document.body.append(trigger);
  trigger.focus();

  const { rerender } = render(
    <Dialog labelledBy="song" onClose={() => {}}>
      <h2 id="song">Second Summer</h2>
    </Dialog>,
  );
  expect(screen.getByRole('dialog', { name: 'Second Summer' })).toBeVisible();
  expect(trigger).not.toHaveFocus();

  // Programmatic unmount without calling dismiss().
  rerender(<div />);
  expect(trigger).toHaveFocus();
  trigger.remove();
});

async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve();
  });
}

it('Dialog stays open across StrictMode remounts when close events fire asynchronously', async () => {
  const user = userEvent.setup();
  const { showModal, close } = stubDialog({ closeEvent: 'async' });
  const trigger = document.createElement('button');
  trigger.textContent = 'Open song';
  document.body.append(trigger);
  trigger.focus();

  const onClose = vi.fn();
  render(
    <StrictMode>
      <Dialog labelledBy="song" onClose={onClose} closeLabel="Close details">
        <h2 id="song">Second Summer</h2>
      </Dialog>
    </StrictMode>,
  );

  await flushMicrotasks();

  expect(showModal).toHaveBeenCalledTimes(2);
  expect(close).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
  const dialog = screen.getByRole('dialog', { name: 'Second Summer' });
  expect(dialog).toHaveAttribute('open');
  expect(dialog).toBeVisible();

  await user.click(screen.getByRole('button', { name: 'Close details' }));
  await flushMicrotasks();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(trigger).toHaveFocus();
  trigger.remove();
});

it('Dialog stays open when restoreFocus toggles while open and respects the updated value', async () => {
  const user = userEvent.setup();
  const { showModal, close } = stubDialog({ closeEvent: 'async' });
  const trigger = document.createElement('button');
  trigger.textContent = 'Open song';
  document.body.append(trigger);
  trigger.focus();

  const onClose = vi.fn();
  const { rerender } = render(
    <Dialog
      labelledBy="song"
      onClose={onClose}
      closeLabel="Close details"
      restoreFocus
    >
      <h2 id="song">Second Summer</h2>
    </Dialog>,
  );

  rerender(
    <Dialog
      labelledBy="song"
      onClose={onClose}
      closeLabel="Close details"
      restoreFocus={false}
    >
      <h2 id="song">Second Summer</h2>
    </Dialog>,
  );

  await flushMicrotasks();

  expect(showModal).toHaveBeenCalledTimes(1);
  expect(close).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog', { name: 'Second Summer' })).toBeVisible();

  await user.keyboard('{Escape}');
  await flushMicrotasks();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(trigger).not.toHaveFocus();
  trigger.remove();
});

it('Dialog handles close button, Escape, backdrop click, native close, and clean unmount with async close events', async () => {
  const user = userEvent.setup();
  stubDialog({ closeEvent: 'async' });
  const trigger = document.createElement('button');
  trigger.textContent = 'Open song';
  document.body.append(trigger);

  // Close button
  trigger.focus();
  const onButtonClose = vi.fn();
  const { rerender, unmount } = render(
    <Dialog
      key="button"
      labelledBy="song"
      onClose={onButtonClose}
      closeLabel="Close details"
    >
      <h2 id="song">Second Summer</h2>
    </Dialog>,
  );
  await user.click(screen.getByRole('button', { name: 'Close details' }));
  await flushMicrotasks();
  expect(onButtonClose).toHaveBeenCalledTimes(1);
  expect(trigger).toHaveFocus();

  // Escape key
  trigger.focus();
  const onEscapeClose = vi.fn();
  rerender(
    <Dialog
      key="escape"
      labelledBy="song"
      onClose={onEscapeClose}
      closeLabel="Close details"
    >
      <h2 id="song">Second Summer</h2>
    </Dialog>,
  );
  await user.keyboard('{Escape}');
  await flushMicrotasks();
  expect(onEscapeClose).toHaveBeenCalledTimes(1);
  expect(trigger).toHaveFocus();

  // Backdrop click
  trigger.focus();
  const onBackdropClose = vi.fn();
  rerender(
    <Dialog
      key="backdrop"
      labelledBy="song"
      onClose={onBackdropClose}
      closeLabel="Close details"
      closeOnBackdrop
    >
      <h2 id="song">Second Summer</h2>
    </Dialog>,
  );
  await user.click(screen.getByRole('dialog', { name: 'Second Summer' }));
  await flushMicrotasks();
  expect(onBackdropClose).toHaveBeenCalledTimes(1);
  expect(trigger).toHaveFocus();

  // Native dialog.close() (e.g. <form method="dialog"> or browser dismissal)
  trigger.focus();
  const onNativeClose = vi.fn();
  rerender(
    <Dialog
      key="native"
      labelledBy="song"
      onClose={onNativeClose}
      closeLabel="Close details"
    >
      <h2 id="song">Second Summer</h2>
    </Dialog>,
  );
  const dialog = screen.getByRole('dialog', {
    name: 'Second Summer',
  }) as HTMLDialogElement;
  act(() => {
    dialog.close();
  });
  await flushMicrotasks();
  expect(onNativeClose).toHaveBeenCalledTimes(1);
  expect(trigger).toHaveFocus();

  // Clean unmount without remounting should not invoke onClose
  const onUnmountClose = vi.fn();
  rerender(
    <Dialog
      key="unmount"
      labelledBy="song"
      onClose={onUnmountClose}
      closeLabel="Close details"
    >
      <h2 id="song">Second Summer</h2>
    </Dialog>,
  );
  unmount();
  await flushMicrotasks();
  expect(onUnmountClose).not.toHaveBeenCalled();

  trigger.remove();
});

it('DateSwapButton moves focus to the start input on swap unmount, but not on direct edits or disabled/unmounted targets', async () => {
  const user = userEvent.setup();

  function SwapHarness({
    disableTarget = false,
    unmountTargetOnSwap = false,
  }: {
    disableTarget?: boolean;
    unmountTargetOnSwap?: boolean;
  }) {
    const [from, setFrom] = useState('2026-06-01');
    const [to, setTo] = useState('2025-01-01');
    const [showTarget, setShowTarget] = useState(true);
    const fromRef = useRef<HTMLInputElement>(null);
    const inverted = Boolean(from && to && from > to);
    return (
      <div>
        {showTarget && (
          <label>
            From
            <input
              ref={fromRef}
              type="date"
              value={from}
              disabled={disableTarget}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
        )}
        <label>
          Through
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        {inverted && (
          <DateSwapButton
            focusTargetRef={fromRef}
            onSwap={() => {
              setFrom(to);
              setTo(from);
              if (unmountTargetOnSwap) setShowTarget(false);
            }}
          >
            Swap dates
          </DateSwapButton>
        )}
      </div>
    );
  }

  // 1. Activating Swap dates moves focus to From when the button unmounts.
  const first = render(
    <StrictMode>
      <SwapHarness />
    </StrictMode>,
  );
  const fromInput = screen.getByLabelText('From');
  const swapButton = screen.getByRole('button', { name: 'Swap dates' });
  expect(swapButton).toHaveClass('ui-button', 'is-compact', 'ui-date-swap');
  await user.click(swapButton);
  expect(
    screen.queryByRole('button', { name: 'Swap dates' }),
  ).not.toBeInTheDocument();
  expect(fromInput).toHaveFocus();
  first.unmount();

  // 2. Fixing the inverted range by typing into Through does not steal focus to From.
  const second = render(<SwapHarness />);
  const throughInput = screen.getByLabelText('Through');
  await user.clear(throughInput);
  await user.type(throughInput, '2026-12-01');
  expect(
    screen.queryByRole('button', { name: 'Swap dates' }),
  ).not.toBeInTheDocument();
  expect(throughInput).toHaveFocus();
  second.unmount();

  // 3. Disabled target input is not focused.
  const third = render(<SwapHarness disableTarget />);
  const disabledFrom = screen.getByLabelText('From');
  await user.click(screen.getByRole('button', { name: 'Swap dates' }));
  expect(disabledFrom).not.toHaveFocus();
  third.unmount();

  // 4. Unmounted target input does not throw or focus a detached node.
  const fourth = render(<SwapHarness unmountTargetOnSwap />);
  await user.click(screen.getByRole('button', { name: 'Swap dates' }));
  expect(screen.queryByLabelText('From')).not.toBeInTheDocument();
  fourth.unmount();
});

it('useFocusOnTransition focuses only on false-to-true transitions when target is enabled and mounted', async () => {
  const user = userEvent.setup();

  function TransitionHarness({
    initialActive = false,
    disableTarget = false,
  }: {
    initialActive?: boolean;
    disableTarget?: boolean;
  }) {
    const [active, setActive] = useState(initialActive);
    const targetRef = useRef<HTMLButtonElement>(null);
    useFocusOnTransition(active, targetRef);
    return (
      <div>
        <button ref={targetRef} type="button" disabled={disableTarget}>
          Cancel
        </button>
        <button type="button" disabled={active} onClick={() => setActive(true)}>
          Reset
        </button>
        <button type="button" onClick={() => setActive(false)}>
          Edit
        </button>
      </div>
    );
  }

  // Initial mount with active=true must not move focus.
  const initialTrue = render(<TransitionHarness initialActive />);
  expect(screen.getByRole('button', { name: 'Cancel' })).not.toHaveFocus();
  initialTrue.unmount();

  // false -> true focuses Cancel; true -> false leaves focus on Edit.
  const flow = render(
    <StrictMode>
      <TransitionHarness />
    </StrictMode>,
  );
  const cancelBtn = screen.getByRole('button', { name: 'Cancel' });
  const resetBtn = screen.getByRole('button', { name: 'Reset' });
  const editBtn = screen.getByRole('button', { name: 'Edit' });
  expect(cancelBtn).not.toHaveFocus();

  await user.click(resetBtn);
  expect(cancelBtn).toHaveFocus();

  await user.click(editBtn);
  expect(editBtn).toHaveFocus();
  flow.unmount();

  // Disabled target is not focused on false -> true transition.
  const disabledTarget = render(<TransitionHarness disableTarget />);
  await user.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.getByRole('button', { name: 'Cancel' })).not.toHaveFocus();
  disabledTarget.unmount();
});
