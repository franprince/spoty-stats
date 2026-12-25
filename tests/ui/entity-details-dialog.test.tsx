import '@testing-library/jest-dom/vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ESLint } from 'eslint';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EntityDetailItem } from '../../src/shared/types';

type ViteManifestEntry = {
  file: string;
  imports?: string[];
  css?: string[];
  isDynamicEntry?: boolean;
};

const manifestPath = resolve(process.cwd(), 'dist/.vite/manifest.json');

const deferred = vi.hoisted(() => {
  let resolve!: (mod: { EntityDetails: unknown }) => void;
  const promise = new Promise<{ EntityDetails: unknown }>((r) => {
    resolve = r;
  });
  return { promise, resolve };
});

vi.mock('../../src/components/EntityDetails', () => deferred.promise);

import { EntityDetailsDialog } from '../../src/components/EntityDetailsDialog';

afterEach(() => {
  cleanup();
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

    deferred.resolve({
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
      }) => (
        <div role="dialog" aria-label={detailItem.name}>
          <span>
            {kind}:{detailItem.key}:{timezone}:{query}
          </span>
          <button onClick={close}>Close</button>
        </div>
      ),
    });

    const dialog = await screen.findByRole('dialog', { name: 'Alpha' });
    expect(dialog).toHaveTextContent(
      'artist:alpha:UTC:timezone=UTC&range=all&content=music&minimum_ms=0',
    );
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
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
