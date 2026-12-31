import { lazy, Suspense, useRef, useState, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClientProvider } from '@tanstack/react-query';
import App from '../../src/App';
import { Explore } from '../../src/components/Explore';
import { SectionShell } from '../../src/components/SectionShell';
import { ErrorBoundary } from '../../src/components/ui';
import {
  installChunkRecovery,
  isChunkLoadError,
  lazyWithRetry,
  trySessionReload,
} from '../../src/lib/lazy-recovery';
import { mountMainApp, parseBootstrap } from '../../src/bootstrap';
import { mountPublicApp } from '../../src/public-bootstrap';
import { createQueryClient as createClient } from './fixtures/app-harness';
import { emptyTimeline } from './fixtures/home-timeline';
import { report } from './fixtures/report';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
});

function Boom({ message = 'INTERNAL_STACK_SECRET_42' }: { message?: string }) {
  throw new Error(message);
}

describe('ErrorBoundary tiers and reset behavior', () => {
  it('renders the app-level poster fallback with Reload app and Go to Home without leaking raw errors', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const onReload = vi.fn();
    const onGoHome = vi.fn();

    render(
      <ErrorBoundary tier="app" onReload={onReload} onGoHome={onGoHome}>
        <Boom message="TypeError: Cannot read properties of undefined (reading 'secret')" />
      </ErrorBoundary>,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Music Stats couldn’t load');
    expect(alert).not.toHaveTextContent('TypeError');
    expect(alert).not.toHaveTextContent('secret');

    await user.click(screen.getByRole('button', { name: 'Reload app' }));
    expect(onReload).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Go to Home' }));
    expect(onGoHome).toHaveBeenCalledTimes(1);
  });

  it('resets a section boundary automatically when resetKey changes and on Try again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    let shouldFail = true;

    function Flaky() {
      if (shouldFail) throw new Error('render fault');
      return <p>Section recovered</p>;
    }

    function Harness() {
      const [tab, setTab] = useState('compare');
      return (
        <div>
          <button type="button" onClick={() => setTab('habits')}>
            Switch section
          </button>
          <ErrorBoundary
            tier="section"
            name="Compare eras"
            subject="this tool"
            resetKey={tab}
          >
            <Flaky />
          </ErrorBoundary>
        </div>
      );
    }

    render(<Harness />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Compare eras couldn’t load');
    expect(alert).toHaveTextContent(
      'Something went wrong while loading this tool. Your listening data is safe and the rest of Music Stats is unaffected.',
    );
    expect(alert).not.toHaveTextContent('render fault');

    // Recover via Try again button
    shouldFail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('Section recovered')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // Fail again, then recover automatically by changing resetKey
    cleanup();
    shouldFail = true;
    render(<Harness />);
    expect(screen.getByRole('alert')).toBeInTheDocument();

    shouldFail = false;
    await user.click(screen.getByRole('button', { name: 'Switch section' }));
    expect(screen.getByText('Section recovered')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('supports compact widget fallback with dismiss and silent skip mode', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const onDismiss = vi.fn();

    render(
      <div>
        <ErrorBoundary
          tier="widget"
          name="Listening details"
          onDismiss={onDismiss}
        >
          <Boom />
        </ErrorBoundary>
        <ErrorBoundary tier="widget" silent>
          <Boom />
        </ErrorBoundary>
        <p>Main content stays readable</p>
      </div>,
    );

    expect(screen.getByText('Main content stays readable')).toBeInTheDocument();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Listening details couldn’t load.');
    await user.click(within(alert).getByRole('button', { name: 'Close' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('portals dialog tier fallbacks to document.body, restores focus on Escape/backdrop/Close, and retries via Try again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    let shouldFail = true;

    function FlakyModal() {
      if (shouldFail) throw new Error('SECRET_MODAL_STACK_TRACE');
      return <p>Modal details recovered</p>;
    }

    function Harness() {
      const [open, setOpen] = useState(false);
      const triggerRef = useRef<HTMLButtonElement>(null);
      return (
        <div data-testid="host">
          <button ref={triggerRef} type="button" onClick={() => setOpen(true)}>
            Open details
          </button>
          {open && (
            <ErrorBoundary
              tier="dialog"
              name="Listening details"
              subject="listening details"
              returnFocusTo={triggerRef}
              onDismiss={() => setOpen(false)}
            >
              <FlakyModal />
            </ErrorBoundary>
          )}
        </div>
      );
    }

    const { container } = render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Open details' });
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', {
      name: 'Listening details couldn’t load',
    });
    expect(dialog.parentElement).toBe(document.body);
    expect(container).not.toContainElement(dialog);
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    const alert = within(dialog).getByRole('alert');
    expect(alert).toHaveTextContent('Listening details couldn’t load');
    expect(alert).toHaveTextContent(
      'Something went wrong while opening listening details. Your listening data is safe and the rest of Music Stats is unaffected.',
    );
    expect(alert).not.toHaveTextContent('SECRET_MODAL_STACK_TRACE');
    expect(
      within(dialog).getByRole('button', { name: 'Close dialog' }),
    ).toBeInTheDocument();

    // Escape dismisses and restores focus to trigger.
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    // Backdrop click dismisses and restores focus to trigger.
    await user.click(trigger);
    const secondDialog = screen.getByRole('dialog', {
      name: 'Listening details couldn’t load',
    });
    fireEvent.click(secondDialog);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    // Close button dismisses and restores focus to trigger.
    await user.click(trigger);
    const thirdDialog = screen.getByRole('dialog', {
      name: 'Listening details couldn’t load',
    });
    await user.click(
      within(thirdDialog).getByRole('button', { name: 'Close' }),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    // Try again clears failure and renders recovered content.
    await user.click(trigger);
    shouldFail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('Modal details recovered')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('advances LazyRetryContext when Try again is clicked in dialog tier', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const reload = vi.fn();
    expect(trySessionReload('dialog-chunk', reload)).toBe(true);

    let calls = 0;
    let shouldFail = true;
    const LazyModal = lazyWithRetry(
      async () => {
        calls += 1;
        if (shouldFail) {
          throw new TypeError(
            'Failed to fetch dynamically imported module: /assets/dialog-modal.js',
          );
        }
        return { default: () => <p>Dialog chunk recovered</p> };
      },
      { key: 'dialog-chunk', reload },
    );

    render(
      <ErrorBoundary
        tier="dialog"
        name="Listening details"
        subject="listening details"
        onDismiss={() => {}}
      >
        <Suspense fallback={<p>Loading…</p>}>
          <LazyModal />
        </Suspense>
      </ErrorBoundary>,
    );

    const dialog = await screen.findByRole('dialog', {
      name: 'Listening details couldn’t load',
    });
    expect(dialog.parentElement).toBe(document.body);
    const callsBeforeRetry = calls;

    shouldFail = false;
    await user.click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByText('Dialog chunk recovered'),
    ).toBeInTheDocument();
    expect(calls).toBeGreaterThan(callsBeforeRetry);
  });
});

describe('SectionShell', () => {
  it('renders AnalyticsSkeleton with loadingLabel and loadingLayout while suspended', async () => {
    let resolveModule!: (mod: { default: () => ReactElement }) => void;
    const LazyContent = lazy(
      () =>
        new Promise<{ default: () => ReactElement }>((resolve) => {
          resolveModule = resolve;
        }),
    );

    render(
      <SectionShell
        name="Home"
        loadingLabel="Loading home…"
        loadingLayout="dashboard"
      >
        <LazyContent />
      </SectionShell>,
    );

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Loading home…');
    expect(status).toHaveClass('analytics-loading-dashboard');

    resolveModule({ default: () => <p>Home loaded</p> });
    expect(await screen.findByText('Home loaded')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('recovers via Try again and resetKey changes while forwarding subject and hint', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    let shouldFail = true;

    function Flaky() {
      if (shouldFail) throw new Error('section boom');
      return <p>Tool ready</p>;
    }

    function Harness() {
      const [key, setKey] = useState('era-1');
      return (
        <div>
          <button type="button" onClick={() => setKey('era-2')}>
            Change resetKey
          </button>
          <SectionShell
            name="Compare eras"
            subject="this tool"
            hint="Switch to another tab."
            resetKey={key}
            loadingLabel="Loading compare eras…"
          >
            <Flaky />
          </SectionShell>
        </div>
      );
    }

    render(<Harness />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Compare eras couldn’t load');
    expect(alert).toHaveTextContent(
      'Something went wrong while loading this tool.',
    );
    expect(alert).toHaveTextContent('Switch to another tab.');

    shouldFail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('Tool ready')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    cleanup();
    shouldFail = true;
    render(<Harness />);
    expect(screen.getByRole('alert')).toBeInTheDocument();

    shouldFail = false;
    await user.click(screen.getByRole('button', { name: 'Change resetKey' }));
    expect(screen.getByText('Tool ready')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('hides fallback when inactive and resets automatically when re-activated', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    let shouldFail = true;

    function Flaky() {
      if (shouldFail) throw new Error('inactive boom');
      return <p>Stories ready</p>;
    }

    function Harness() {
      const [active, setActive] = useState(true);
      return (
        <div>
          <button type="button" onClick={() => setActive((value) => !value)}>
            Toggle active
          </button>
          <SectionShell
            name="Stories"
            subject="this tool"
            active={active}
            loadingLabel="Loading stories…"
          >
            <Flaky />
          </SectionShell>
        </div>
      );
    }

    render(<Harness />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Stories couldn’t load',
    );

    // Deactivating hides the error fallback.
    await user.click(screen.getByRole('button', { name: 'Toggle active' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // Re-activating automatically resets the boundary.
    shouldFail = false;
    await user.click(screen.getByRole('button', { name: 'Toggle active' }));
    expect(screen.getByText('Stories ready')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('remounts keyed children when their React key changes inside SectionShell', async () => {
    const user = userEvent.setup();

    function StatefulChild({ label }: { label: string }) {
      const [draft, setDraft] = useState('');
      return (
        <input
          aria-label={label}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
      );
    }

    function Harness() {
      const [kind, setKind] = useState('genres');
      return (
        <div>
          <button type="button" onClick={() => setKind('decades')}>
            Switch kind
          </button>
          <SectionShell
            name={`Your most recorded ${kind}`}
            subject="these rankings"
            resetKey={kind}
            loadingLabel="Loading rankings…"
          >
            <StatefulChild key={kind} label="Draft filter" />
          </SectionShell>
        </div>
      );
    }

    render(<Harness />);
    const input = screen.getByLabelText('Draft filter');
    await user.type(input, 'ambient');
    expect(input).toHaveValue('ambient');

    await user.click(screen.getByRole('button', { name: 'Switch kind' }));
    expect(screen.getByLabelText('Draft filter')).toHaveValue('');
  });
});

describe('Route-level isolation and sign-out error feedback in App', () => {
  it('keeps top nav usable on route crash and clears the error when switching tabs', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/session') {
          return Response.json({
            authenticated: true,
            password_required: true,
          });
        }
        if (url.includes('/analytics/revision')) {
          return Response.json({ revision: 1 });
        }
        if (url.startsWith('/api/home-timeline')) {
          return Response.json(emptyTimeline);
        }
        if (url.startsWith('/api/on-this-day')) {
          return Response.json({
            month: 12,
            day: 15,
            years: [],
            today: '2026-12-15',
            earliest: null,
          });
        }
        return Response.json(report);
      }),
    );

    function CrashingHome() {
      throw new Error('Home render crash');
    }

    const client = createClient();
    render(
      <QueryClientProvider client={client}>
        <App initialHome={CrashingHome as never} />
      </QueryClientProvider>,
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Home couldn’t load');
    const main = screen.getByRole('main');
    expect(within(main).getByRole('alert')).toBe(alert);
    // Top navigation bar remains rendered and interactive.
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    await user.click(within(nav).getByRole('link', { name: 'Moments' }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'On this day' }),
      ).toBeInTheDocument();
    });
    expect(screen.queryByText('Home couldn’t load')).not.toBeInTheDocument();
  });

  it('shows an accessible error alert when DELETE /api/session fails instead of rejecting unhandled', async () => {
    const user = userEvent.setup();
    let deleteAttempts = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/session' && init?.method === 'DELETE') {
          deleteAttempts += 1;
          return new Response(JSON.stringify({ error: 'Offline' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/session') {
          return Response.json({
            authenticated: true,
            password_required: true,
          });
        }
        if (url.includes('/analytics/revision')) {
          return Response.json({ revision: 1 });
        }
        if (url.startsWith('/api/home-timeline')) {
          return Response.json(emptyTimeline);
        }
        return Response.json(report);
      }),
    );

    const client = createClient();
    render(
      <QueryClientProvider client={client}>
        <App />
      </QueryClientProvider>,
    );

    const signOutButton = await screen.findByRole('button', {
      name: 'Sign out',
    });
    await user.click(signOutButton);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'Could not sign out. Check your connection and try again.',
    );
    expect(deleteAttempts).toBe(1);

    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(deleteAttempts).toBe(2));
  });
});

describe('Explore sibling tool isolation', () => {
  it('isolates a crash in one Explore tool while preserving drafts in sibling visited tools', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.startsWith('/api/chapters')) {
          return Response.json({ chapters: [] });
        }
        if (url.startsWith('/api/explore/compare')) {
          // Malformed compare leaders array causes CompareEras to throw during render.
          return Response.json({
            earlier: {
              from: '2025-01-01',
              to: '2025-12-31',
              events: 2,
              measured_ms: 0,
              measured_events: 0,
              active_days: 1,
            },
            later: {
              from: '2026-01-01',
              to: '2026-06-01',
              events: 3,
              measured_ms: 0,
              measured_events: 0,
              active_days: 2,
            },
            relationship: {
              shared_artists: 1,
              new_artists: 0,
              returning_artists: 0,
            },
            leaders: [null],
          });
        }
        return Response.json(report);
      }),
    );

    function Harness() {
      const [section, setSection] = useState('chapters');
      return (
        <>
          <nav aria-label="Explore sections">
            <button type="button" onClick={() => setSection('chapters')}>
              Life chapters
            </button>
            <button type="button" onClick={() => setSection('compare')}>
              Compare eras
            </button>
          </nav>
          <Explore
            archive={{ first_day: '2026-09-01', last_day: '2026-09-28' }}
            query="timezone=UTC&range=all&content=music&minimum_ms=0"
            section={section}
            month=""
            onSection={setSection}
          />
        </>
      );
    }

    const client = createClient();
    render(
      <QueryClientProvider client={client}>
        <Harness />
      </QueryClientProvider>,
    );

    // Open Life chapters and enter a draft chapter name.
    await user.click(
      await screen.findByRole('button', { name: 'Add a chapter' }),
    );
    const titleInput = await screen.findByLabelText('Chapter name');
    await user.clear(titleInput);
    await user.type(titleInput, 'Winter synth wave');
    expect(titleInput).toHaveValue('Winter synth wave');

    // Switch to Compare eras which crashes on render.
    const nav = screen.getByRole('navigation', { name: 'Explore sections' });
    await user.click(within(nav).getByRole('button', { name: 'Compare eras' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Compare eras couldn’t load');

    // Switch back to Life chapters: error hides and the draft is still intact!
    await user.click(
      within(nav).getByRole('button', { name: 'Life chapters' }),
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Chapter name')).toHaveValue(
      'Winter synth wave',
    );
  });
});

describe('lazyWithRetry and vite:preloadError chunk recovery', () => {
  it('detects common dynamic import chunk errors', () => {
    expect(
      isChunkLoadError(
        new TypeError('Failed to fetch dynamically imported module: /x.js'),
      ),
    ).toBe(true);
    expect(
      isChunkLoadError(new Error('Importing a module script failed.')),
    ).toBe(true);
    expect(isChunkLoadError(new Error('Regular runtime bug'))).toBe(false);
  });

  it('retries cleanly via lazyWithRetry without looping on a cached rejection and caps auto-reload to one per session', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const reload = vi.fn();
    let calls = 0;
    let shouldFail = true;

    // Pre-mark the session key as already reloaded to test fallback + manual Try again.
    expect(trySessionReload('test-chunk', reload)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(trySessionReload('test-chunk', reload)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    const LazyWidget = lazyWithRetry(
      async () => {
        calls += 1;
        if (shouldFail) {
          throw new TypeError(
            'Failed to fetch dynamically imported module: /assets/widget.js',
          );
        }
        return { default: () => <p>Chunk recovered after retry</p> };
      },
      { key: 'test-chunk', reload },
    );

    render(
      <ErrorBoundary tier="section" name="Widget">
        <Suspense fallback={<p>Loading…</p>}>
          <LazyWidget />
        </Suspense>
      </ErrorBoundary>,
    );

    // Because reload was already attempted this session, it falls through to the boundary.
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Widget couldn’t load');
    expect(reload).toHaveBeenCalledTimes(1);
    const callsBeforeRetry = calls;
    expect(callsBeforeRetry).toBeGreaterThanOrEqual(1);

    // Clicking Try again calls the loader fresh instead of re-throwing a cached rejection.
    shouldFail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByText('Chunk recovered after retry'),
    ).toBeInTheDocument();
    expect(calls).toBeGreaterThan(callsBeforeRetry);
  });

  it('surfaces a chunk that keeps failing after a network delay instead of refetching it forever', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const reload = vi.fn();
    // The one automatic reload this session is already spent.
    expect(trySessionReload('slow-chunk', reload)).toBe(true);
    let calls = 0;
    let shouldFail = true;
    const LazyWidget = lazyWithRetry(
      () => {
        calls += 1;
        return new Promise<{ default: () => ReactElement }>((resolve, reject) =>
          setTimeout(() => {
            if (shouldFail) {
              reject(
                new TypeError(
                  'Failed to fetch dynamically imported module: /x.js',
                ),
              );
            } else {
              resolve({ default: () => <p>Slow chunk loaded</p> });
            }
          }, 50),
        );
      },
      { key: 'slow-chunk', reload },
    );

    render(
      <ErrorBoundary tier="section" name="Widget">
        <Suspense fallback={<p>Loading…</p>}>
          <LazyWidget />
        </Suspense>
      </ErrorBoundary>,
    );

    const alert = await screen.findByRole('alert', {}, { timeout: 2000 });
    expect(alert).toHaveTextContent('Widget couldn’t load');
    // Give a looping retry time to show itself.
    await new Promise((done) => setTimeout(done, 300));
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    expect(calls).toBeLessThanOrEqual(2);
    expect(reload).toHaveBeenCalledTimes(1);

    shouldFail = false;
    const before = calls;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Slow chunk loaded')).toBeInTheDocument();
    expect(calls).toBe(before + 1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('never reloads the page for a chunk under a silent widget, and renders nothing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reload = vi.fn();
    const uninstall = installChunkRecovery(reload);
    let fail!: (error: unknown) => void;
    const QuietWidget = lazyWithRetry(
      () =>
        new Promise<{ default: () => ReactElement }>((_, reject) => {
          fail = reject;
        }),
      { key: 'quiet-chunk', reload },
    );
    try {
      const { container } = render(
        <section data-testid="host">
          <p>Page content</p>
          <ErrorBoundary tier="widget" silent>
            <Suspense fallback={null}>
              <QuietWidget />
            </Suspense>
          </ErrorBoundary>
        </section>,
      );
      await waitFor(() => expect(fail).toBeTypeOf('function'));
      // Vite reports the failed import while it is still in flight.
      const preload = new Event('vite:preloadError', { cancelable: true });
      window.dispatchEvent(preload);
      expect(preload.defaultPrevented).toBe(false);
      fail(new TypeError('Failed to fetch dynamically imported module: /q.js'));
      await waitFor(() =>
        expect(
          container.querySelector('[data-testid="host"]')!.children,
        ).toHaveLength(1),
      );
      expect(screen.getByText('Page content')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(reload).not.toHaveBeenCalled();
      expect(sessionStorage.length).toBe(0);
    } finally {
      uninstall();
    }
  });

  it('renders a named export with typed props via the named-export overload', async () => {
    function NamedCard({ label, count }: { label: string; count: number }) {
      return (
        <p>
          {label}: {count}
        </p>
      );
    }

    const LazyNamedCard = lazyWithRetry(
      async () => ({ NamedCard, helperValue: 42 }),
      'NamedCard',
      { key: 'named-props-chunk' },
    );

    render(
      <ErrorBoundary tier="section" name="Named card">
        <Suspense fallback={<p>Loading…</p>}>
          <LazyNamedCard label="Tracks" count={12} />
        </Suspense>
      </ErrorBoundary>,
    );

    expect(await screen.findByText('Tracks: 12')).toBeInTheDocument();
  });

  it('triggers a session reload on stale-chunk error for a named-export loader', async () => {
    const reload = vi.fn();
    const LazyNamed = lazyWithRetry(
      async (): Promise<{ StaleWidget: () => ReactElement }> => {
        throw new TypeError(
          'Failed to fetch dynamically imported module: /assets/stale-named.js',
        );
      },
      'StaleWidget',
      { key: 'named-stale-chunk', reload },
    );

    render(
      <ErrorBoundary tier="section" name="Named widget">
        <Suspense fallback={<p>Loading…</p>}>
          <LazyNamed />
        </Suspense>
      </ErrorBoundary>,
    );

    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('retries a named-export loader cleanly after ErrorBoundary reset without caching a failed promise', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const reload = vi.fn();
    expect(trySessionReload('named-retry-chunk', reload)).toBe(true);

    let calls = 0;
    let shouldFail = true;

    function RecoveredPanel({ heading }: { heading: string }) {
      return <p>{heading}</p>;
    }

    const LazyPanel = lazyWithRetry(
      async () => {
        calls += 1;
        if (shouldFail) {
          throw new TypeError(
            'Failed to fetch dynamically imported module: /assets/named-panel.js',
          );
        }
        return { RecoveredPanel };
      },
      'RecoveredPanel',
      { key: 'named-retry-chunk', reload },
    );

    render(
      <ErrorBoundary tier="section" name="Named panel">
        <Suspense fallback={<p>Loading…</p>}>
          <LazyPanel heading="Named chunk recovered" />
        </Suspense>
      </ErrorBoundary>,
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Named panel couldn’t load');
    expect(reload).toHaveBeenCalledTimes(1);
    const callsBeforeRetry = calls;
    expect(callsBeforeRetry).toBeGreaterThanOrEqual(1);

    shouldFail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByText('Named chunk recovered'),
    ).toBeInTheDocument();
    expect(calls).toBeGreaterThan(callsBeforeRetry);
  });

  it('can recover from a later stale deploy once the page has settled', () => {
    vi.useFakeTimers();
    const reload = vi.fn();
    // This page was opened by the reload a stale chunk caused.
    expect(trySessionReload('vite-preload', reload)).toBe(true);
    const uninstall = installChunkRecovery(reload, { settleMs: 1000 });
    try {
      vi.advanceTimersByTime(1000);
      const later = new Event('vite:preloadError', { cancelable: true });
      window.dispatchEvent(later);
      expect(later.defaultPrevented).toBe(true);
      expect(reload).toHaveBeenCalledTimes(2);
    } finally {
      uninstall();
      vi.useRealTimers();
    }
  });

  it('keeps the reload guard when chunks fail before the page settles', () => {
    vi.useFakeTimers();
    const reload = vi.fn();
    expect(trySessionReload('vite-preload', reload)).toBe(true);
    const uninstall = installChunkRecovery(reload, { settleMs: 1000 });
    try {
      const early = new Event('vite:preloadError', { cancelable: true });
      window.dispatchEvent(early);
      expect(early.defaultPrevented).toBe(false);
      vi.advanceTimersByTime(5000);
      const later = new Event('vite:preloadError', { cancelable: true });
      window.dispatchEvent(later);
      expect(later.defaultPrevented).toBe(false);
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      uninstall();
      vi.useRealTimers();
    }
  });

  it('guards vite:preloadError to a single session reload', () => {
    const reload = vi.fn();
    const uninstall = installChunkRecovery(reload);
    try {
      const first = new Event('vite:preloadError', { cancelable: true });
      window.dispatchEvent(first);
      expect(first.defaultPrevented).toBe(true);
      expect(reload).toHaveBeenCalledTimes(1);

      const second = new Event('vite:preloadError', { cancelable: true });
      window.dispatchEvent(second);
      expect(second.defaultPrevented).toBe(false);
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      uninstall();
    }
  });
});

describe('Bootstrap JSON and dynamic Home import guards', () => {
  it('falls back to createRoot on malformed #home-bootstrap JSON without throwing', async () => {
    const container = document.createElement('div');
    const script = document.createElement('script');
    script.id = 'home-bootstrap';
    script.type = 'application/json';
    script.textContent = '{not valid json';
    document.body.appendChild(script);

    const renderSpy = vi.fn();
    const createRootFn = vi.fn(() => ({
      render: renderSpy,
      unmount: vi.fn(),
    })) as unknown as typeof import('react-dom/client').createRoot;
    const hydrateRootFn =
      vi.fn() as unknown as typeof import('react-dom/client').hydrateRoot;

    const mode = await mountMainApp(container, {
      createRootFn,
      hydrateRootFn,
    });

    expect(mode).toBe('client');
    expect(createRootFn).toHaveBeenCalledWith(container);
    expect(renderSpy).toHaveBeenCalledTimes(1);
    expect(hydrateRootFn).not.toHaveBeenCalled();
    expect(document.getElementById('home-bootstrap')).toBeNull();
  });

  it('falls back to createRoot when dynamic Home import rejects during hydration', async () => {
    const container = document.createElement('div');
    const script = document.createElement('script');
    script.id = 'home-bootstrap';
    script.type = 'application/json';
    script.textContent = JSON.stringify({
      timezone: 'UTC',
      session: { authenticated: true },
      revision: { revision: 1 },
      timeline: emptyTimeline,
    });
    document.body.appendChild(script);

    const renderSpy = vi.fn();
    const createRootFn = vi.fn(() => ({
      render: renderSpy,
      unmount: vi.fn(),
    })) as unknown as typeof import('react-dom/client').createRoot;
    const hydrateRootFn =
      vi.fn() as unknown as typeof import('react-dom/client').hydrateRoot;

    const mode = await mountMainApp(container, {
      createRootFn,
      hydrateRootFn,
      loadHome: () => Promise.reject(new Error('Chunk load failed')),
    });

    expect(mode).toBe('client');
    expect(createRootFn).toHaveBeenCalledWith(container);
    expect(renderSpy).toHaveBeenCalledTimes(1);
    expect(hydrateRootFn).not.toHaveBeenCalled();
  });

  it('renders the safe recovery screen when #public-home JSON is corrupted', () => {
    const container = document.createElement('div');
    const script = document.createElement('script');
    script.id = 'public-home';
    script.type = 'application/json';
    script.textContent = '<<<corrupted>>>';
    document.body.appendChild(script);

    const renderSpy = vi.fn();
    const createRootFn = vi.fn(() => ({
      render: renderSpy,
      unmount: vi.fn(),
    })) as unknown as typeof import('react-dom/client').createRoot;
    const hydrateRootFn =
      vi.fn() as unknown as typeof import('react-dom/client').hydrateRoot;

    const mode = mountPublicApp(container, { createRootFn, hydrateRootFn });

    expect(mode).toBe('fallback');
    expect(createRootFn).toHaveBeenCalledWith(container);
    expect(renderSpy).toHaveBeenCalledTimes(1);
    expect(hydrateRootFn).not.toHaveBeenCalled();
    expect(parseBootstrap(null)).toBeNull();
  });
});
