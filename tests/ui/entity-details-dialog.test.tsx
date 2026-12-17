import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EntityDetailItem } from '../../src/shared/types';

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
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
