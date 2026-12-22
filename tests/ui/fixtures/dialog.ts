import { vi } from 'vitest';

export type DialogCloseEventMode = 'none' | 'sync' | 'async';

export type StubDialogOptions = {
  /** Controls whether `close()` dispatches a native `close` event. Defaults to `'none'`. */
  closeEvent?: DialogCloseEventMode;
};

type SavedDescriptors = {
  showModal: PropertyDescriptor | undefined;
  close: PropertyDescriptor | undefined;
};

let saved: SavedDescriptors | null = null;

/**
 * Stubs `HTMLDialogElement.prototype.showModal` and `close` for jsdom tests.
 * Captures the original own property descriptors on first stubbing so
 * `restoreDialog()` restores or deletes them without leaking across suites.
 */
export function stubDialog(options: StubDialogOptions = {}) {
  const { closeEvent = 'none' } = options;
  if (saved === null) {
    saved = {
      showModal: Object.getOwnPropertyDescriptor(
        HTMLDialogElement.prototype,
        'showModal',
      ),
      close: Object.getOwnPropertyDescriptor(
        HTMLDialogElement.prototype,
        'close',
      ),
    };
  }

  const showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  const close = vi.fn(function (this: HTMLDialogElement) {
    if (closeEvent === 'async') {
      if (!this.hasAttribute('open')) return;
      this.removeAttribute('open');
      queueMicrotask(() => {
        this.dispatchEvent(new Event('close'));
      });
      return;
    }
    this.removeAttribute('open');
    if (closeEvent === 'sync') {
      this.dispatchEvent(new Event('close'));
    }
  });

  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value: showModal,
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value: close,
  });

  return { showModal, close };
}

/**
 * Restores `HTMLDialogElement.prototype.showModal` and `close` to the own
 * property descriptors present before the first `stubDialog()` call.
 */
export function restoreDialog() {
  if (saved === null) return;
  const descriptors = saved;
  saved = null;
  for (const name of ['showModal', 'close'] as const) {
    const descriptor = descriptors[name];
    if (descriptor) {
      Object.defineProperty(HTMLDialogElement.prototype, name, descriptor);
    } else {
      Reflect.deleteProperty(HTMLDialogElement.prototype, name);
    }
  }
}
