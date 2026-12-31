import '@testing-library/jest-dom/vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useState } from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ESLint } from 'eslint';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EntityDetailItem } from '../../src/shared/types';
import { trySessionReload } from '../../src/lib/lazy-recovery';

type ViteManifestEntry = {
  file: string;
  imports?: string[];
  css?: string[];
  isDynamicEntry?: boolean;
};

const manifestPath = resolve(process.cwd(), 'dist/.vite/manifest.json');

const mockState = vi.hoisted(() => {
  let resolve!: (mod: { EntityDetails: unknown }) => void;
  const promise = new Promise<{ EntityDetails: unknown }>((r) => {
    resolve = r;
  });
  return { promise, resolve, shouldThrow: false };
});

vi.mock('../../src/components/EntityDetails', () => mockState.promise);

import {
  EntityDetailsDialog,
  type EntityDetailTarget,
} from '../../src/components/EntityDetailsDialog';

afterEach(() => {
  cleanup();
  mockState.shouldThrow = false;
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('EntityDetailsDialog', () => {
  it('renders nothing when detail is null', () => {
    const { container } = render(
      <EntityDetailsDialog
        detail={null}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        timezone="UTC"
        onClose={() => {}}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('announces loading while the lazy chunk is pending and forwards props once loaded', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const item: EntityDetailItem = { key: 'alpha', name: 'Alpha' };
    const { container } = render(
      <div data-testid="host">
        <EntityDetailsDialog
          detail={{ kind: 'artist', item }}
          query="timezone=UTC&range=all&content=music&minimum_ms=0"
          timezone="UTC"
          onClose={onClose}
        />
      </div>,
    );

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Loading listening details…');
    const loadingDialog = screen.getByRole('dialog', {
      name: 'Listening details',
    });
    expect(loadingDialog).toContainElement(status);
    expect(loadingDialog.parentElement).toBe(document.body);
    expect(container).not.toContainElement(status);

    mockState.resolve({
      EntityDetails: ({
        kind,
        item: detailItem,
        query,
        timezone,
        close,
      }: {
        kind: string;
        item: EntityDetailItem;
        query: string;
        timezone: string;
        close: () => void;
      }) => {
        if (mockState.shouldThrow) {
          throw new Error('INTERNAL_RENDER_CRASH_SECRET');
        }
        return (
          <div role="dialog" aria-label={detailItem.name}>
            <span>
              {kind}:{detailItem.key}:{timezone}:{query}
            </span>
            <button onClick={close}>Close</button>
          </div>
        );
      },
    });

    const dialog = await screen.findByRole('dialog', { name: 'Alpha' });
    expect(dialog).toHaveTextContent(
      'artist:alpha:UTC:timezone=UTC&range=all&content=music&minimum_ms=0',
    );
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders a portalled error dialog on render failure, restores focus on dismiss, and resets when re-selecting the same entity', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const item: EntityDetailItem = { key: 'alpha', name: 'Alpha' };

    function Harness() {
      const [detail, setDetail] = useState<EntityDetailTarget | null>(null);
      return (
        <div data-testid="host">
          <button
            type="button"
            onClick={() => setDetail({ kind: 'artist', item })}
          >
            Open Alpha
          </button>
          <EntityDetailsDialog
            detail={detail}
            query="timezone=UTC&range=all&content=music&minimum_ms=0"
            timezone="UTC"
            onClose={() => setDetail(null)}
          />
        </div>
      );
    }

    mockState.shouldThrow = true;
    const { container } = render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open Alpha' });
    await user.click(opener);

    const errorDialog = await screen.findByRole('dialog', {
      name: 'Listening details couldn’t load',
    });
    expect(errorDialog.parentElement).toBe(document.body);
    expect(container).not.toContainElement(errorDialog);
    expect(errorDialog).toContainElement(document.activeElement as HTMLElement);
    const alert = within(errorDialog).getByRole('alert');
    expect(alert).toHaveTextContent('Listening details couldn’t load');
    expect(alert).toHaveTextContent('Your listening data is safe');
    expect(alert).not.toHaveTextContent('INTERNAL_RENDER_CRASH_SECRET');

    // Escape dismisses and restores focus to the opener button.
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();

    // Backdrop click dismisses and restores focus.
    await user.click(opener);
    const secondError = await screen.findByRole('dialog', {
      name: 'Listening details couldn’t load',
    });
    fireEvent.click(secondError);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();

    // Close button dismisses and restores focus.
    await user.click(opener);
    const thirdError = await screen.findByRole('dialog', {
      name: 'Listening details couldn’t load',
    });
    await user.click(within(thirdError).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();

    // Re-selecting the same entity after dismissing resets the boundary and loads cleanly.
    mockState.shouldThrow = false;
    await user.click(opener);
    expect(
      await screen.findByRole('dialog', { name: 'Alpha' }),
    ).toBeInTheDocument();
  });

  it('resets the error boundary when switching to a different entity without closing first', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const alpha: EntityDetailItem = { key: 'alpha', name: 'Alpha' };
    const beta: EntityDetailItem = { key: 'beta', name: 'Beta' };
    const onClose = vi.fn();

    mockState.shouldThrow = true;
    const { rerender } = render(
      <EntityDetailsDialog
        detail={{ kind: 'artist', item: alpha }}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        timezone="UTC"
        onClose={onClose}
      />,
    );

    expect(
      await screen.findByRole('dialog', {
        name: 'Listening details couldn’t load',
      }),
    ).toBeInTheDocument();

    // Switching to another entity changes resetKey and recovers without closing.
    mockState.shouldThrow = false;
    rerender(
      <EntityDetailsDialog
        detail={{ kind: 'artist', item: beta }}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        timezone="UTC"
        onClose={onClose}
      />,
    );

    expect(
      await screen.findByRole('dialog', { name: 'Beta' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps the error dialog visible without reloading or moving focus when rerendered with a new equivalent detail object', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reload = vi.fn();
    expect(trySessionReload('entity-details', reload)).toBe(true);

    let loadCalls = 0;
    let shouldReject = true;

    vi.resetModules();
    vi.doMock('../../src/components/EntityDetails', () => {
      loadCalls += 1;
      if (shouldReject) {
        return Promise.reject(
          new TypeError(
            'Failed to fetch dynamically imported module: /assets/EntityDetails.js',
          ),
        );
      }
      return Promise.resolve({
        EntityDetails: ({
          item: detailItem,
          close,
        }: {
          item: EntityDetailItem;
          close: () => void;
        }) => (
          <div role="dialog" aria-label={detailItem.name}>
            <span>Loaded after reopen</span>
            <button onClick={close}>Close</button>
          </div>
        ),
      });
    });

    try {
      const { EntityDetailsDialog: FreshEntityDetailsDialog } =
        await import('../../src/components/EntityDetailsDialog');
      const onClose = vi.fn();
      const baseItem: EntityDetailItem = { key: 'nujabes', name: 'Nujabes' };

      const { rerender } = render(
        <FreshEntityDetailsDialog
          detail={{ kind: 'artist', item: { ...baseItem } }}
          query="timezone=UTC&range=all&content=music&minimum_ms=0"
          timezone="UTC"
          onClose={onClose}
        />,
      );

      const errorDialog = await screen.findByRole('dialog', {
        name: 'Listening details couldn’t load',
      });
      expect(within(errorDialog).getByRole('alert')).toHaveTextContent(
        'Listening details couldn’t load',
      );
      expect(loadCalls).toBe(1);

      const closeButton = within(errorDialog).getByRole('button', {
        name: 'Close',
      });
      closeButton.focus();
      expect(closeButton).toHaveFocus();

      // Parent rerender creates a brand-new equivalent detail object (as Activity,
      // Origins, and useInsightEntityDetails do). The failed dialog must stay open
      // without triggering another load or moving focus.
      shouldReject = false;
      rerender(
        <FreshEntityDetailsDialog
          detail={{ kind: 'artist', item: { ...baseItem } }}
          query="timezone=UTC&range=all&content=music&minimum_ms=0"
          timezone="UTC"
          onClose={onClose}
        />,
      );

      expect(
        screen.getByRole('dialog', {
          name: 'Listening details couldn’t load',
        }),
      ).toBe(errorDialog);
      expect(within(errorDialog).getByRole('alert')).toBeInTheDocument();
      expect(loadCalls).toBe(1);
      expect(closeButton).toHaveFocus();

      // Closing unmounts the boundary, so reopening the same entity retries cleanly.
      rerender(
        <FreshEntityDetailsDialog
          detail={null}
          query="timezone=UTC&range=all&content=music&minimum_ms=0"
          timezone="UTC"
          onClose={onClose}
        />,
      );
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      rerender(
        <FreshEntityDetailsDialog
          detail={{ kind: 'artist', item: { ...baseItem } }}
          query="timezone=UTC&range=all&content=music&minimum_ms=0"
          timezone="UTC"
          onClose={onClose}
        />,
      );

      await waitFor(() => {
        expect(
          screen.getByRole('dialog', { name: 'Nujabes' }),
        ).toHaveTextContent('Loaded after reopen');
      });
      expect(loadCalls).toBe(2);
    } finally {
      vi.doUnmock('../../src/components/EntityDetails');
    }
  });

  it('renders a portalled error dialog on lazy chunk rejection and recovers when Try again resolves', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const reload = vi.fn();
    expect(trySessionReload('entity-details', reload)).toBe(true);

    let loadCalls = 0;
    let shouldReject = true;

    vi.resetModules();
    vi.doMock('../../src/components/EntityDetails', () => {
      loadCalls += 1;
      if (shouldReject) {
        return Promise.reject(
          new TypeError(
            'Failed to fetch dynamically imported module: /assets/EntityDetails.js',
          ),
        );
      }
      return Promise.resolve({
        EntityDetails: ({
          item: detailItem,
          close,
        }: {
          item: EntityDetailItem;
          close: () => void;
        }) => (
          <div role="dialog" aria-label={detailItem.name}>
            <span>Loaded after chunk retry</span>
            <button onClick={close}>Close</button>
          </div>
        ),
      });
    });

    try {
      const { EntityDetailsDialog: FreshEntityDetailsDialog } =
        await import('../../src/components/EntityDetailsDialog');
      const item: EntityDetailItem = { key: 'nujabes', name: 'Nujabes' };

      function Harness() {
        const [detail, setDetail] = useState<EntityDetailTarget | null>(null);
        return (
          <div data-testid="host">
            <button
              type="button"
              onClick={() => setDetail({ kind: 'artist', item })}
            >
              Open Nujabes
            </button>
            <FreshEntityDetailsDialog
              detail={detail}
              query="timezone=UTC&range=all&content=music&minimum_ms=0"
              timezone="UTC"
              onClose={() => setDetail(null)}
            />
          </div>
        );
      }

      const { container } = render(<Harness />);
      const opener = screen.getByRole('button', { name: 'Open Nujabes' });
      await user.click(opener);

      const errorDialog = await screen.findByRole('dialog', {
        name: 'Listening details couldn’t load',
      });
      expect(errorDialog.parentElement).toBe(document.body);
      expect(container).not.toContainElement(errorDialog);
      expect(within(errorDialog).getByRole('alert')).toHaveTextContent(
        'Listening details couldn’t load',
      );
      expect(loadCalls).toBe(1);

      shouldReject = false;
      await user.click(
        within(errorDialog).getByRole('button', { name: 'Try again' }),
      );

      await waitFor(() => {
        expect(
          screen.getByRole('dialog', { name: 'Nujabes' }),
        ).toHaveTextContent('Loaded after chunk retry');
      });
      expect(loadCalls).toBe(2);
    } finally {
      vi.doUnmock('../../src/components/EntityDetails');
    }
  });

  it('blocks static EntityDetails imports in src/ except EntityDetailsDialog while allowing type imports from shared/types', async () => {
    const eslint = new ESLint({ cwd: process.cwd() });

    const [activityResult] = await eslint.lintText(
      "import { EntityDetails } from './EntityDetails';\nexport const x = EntityDetails;\n",
      { filePath: 'src/components/Activity.tsx' },
    );
    expect(
      activityResult.messages.some(
        (m) => m.ruleId === 'no-restricted-imports' && m.severity === 2,
      ),
    ).toBe(true);

    const [nestedResult] = await eslint.lintText(
      "import { EntityDetails } from '../EntityDetails';\nexport const x = EntityDetails;\n",
      { filePath: 'src/components/listening-stories/Origins.tsx' },
    );
    expect(
      nestedResult.messages.some(
        (m) => m.ruleId === 'no-restricted-imports' && m.severity === 2,
      ),
    ).toBe(true);

    const [typeImportResult] = await eslint.lintText(
      "import type { EntityDetails } from '../shared/types';\nexport type T = EntityDetails;\n",
      { filePath: 'src/components/Activity.tsx' },
    );
    expect(
      typeImportResult.messages.some(
        (m) => m.ruleId === 'no-restricted-imports',
      ),
    ).toBe(false);

    const [dialogBoundaryResult] = await eslint.lintText(
      "import { EntityDetails } from './EntityDetails';\nexport const x = EntityDetails;\n",
      { filePath: 'src/components/EntityDetailsDialog.tsx' },
    );
    expect(
      dialogBoundaryResult.messages.some(
        (m) => m.ruleId === 'no-restricted-imports',
      ),
    ).toBe(false);
  });

  it.skipIf(!existsSync(manifestPath))(
    'keeps EntityDetails and its CSS out of Activity, Habits, ListeningStories, and Origins static manifest graphs',
    () => {
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<
        string,
        ViteManifestEntry
      >;
      const entityDetailsKey = 'src/components/EntityDetails.tsx';
      const entityDetailsEntry = manifest[entityDetailsKey];
      expect(entityDetailsEntry).toBeDefined();
      const entityDetailsCss = new Set(entityDetailsEntry.css ?? []);

      const routeChunks = [
        'src/components/Activity.tsx',
        'src/components/explore/Habits.tsx',
        'src/components/ListeningStories.tsx',
        'src/components/listening-stories/Origins.tsx',
      ];

      // A route module shared with a sibling chunk is keyed by its hashed
      // chunk name ("_ListeningStories-….js") instead of its source path.
      const chunkKey = (src: string) => {
        if (manifest[src]) return src;
        const name = src
          .split('/')
          .pop()!
          .replace(/\.tsx?$/, '');
        return Object.keys(manifest).find(
          (key) =>
            key.startsWith(`_${name}-`) &&
            key.endsWith('.js') &&
            manifest[key].isDynamicEntry,
        );
      };
      for (const route of routeChunks) {
        const root = chunkKey(route);
        expect(root, `${route} must have its own chunk`).toBeDefined();
        if (!root) continue;
        const visited = new Set<string>();
        const css = new Set<string>();
        const stack = [root];
        while (stack.length) {
          const key = stack.pop()!;
          if (visited.has(key)) continue;
          visited.add(key);
          const entry = manifest[key];
          if (!entry) continue;
          for (const sheet of entry.css ?? []) css.add(sheet);
          for (const imp of entry.imports ?? []) stack.push(imp);
        }
        expect(
          visited.has(entityDetailsKey),
          `${root} must not statically import ${entityDetailsKey}`,
        ).toBe(false);
        for (const sheet of entityDetailsCss) {
          expect(
            css.has(sheet),
            `${root} must not statically pull EntityDetails CSS (${sheet})`,
          ).toBe(false);
        }
      }
    },
  );
});
