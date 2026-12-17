import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { usePopoverDismiss } from '../../src/components/ui';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function PopoverHarness({
  open,
  onDismiss,
}: {
  open: boolean;
  onDismiss: () => void;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  usePopoverDismiss(open, panelRef, triggerRef, onDismiss);
  return (
    <div>
      <button ref={triggerRef} type="button">
        Toggle popover
      </button>
      {open && (
        <div ref={panelRef} role="dialog" aria-label="Test popover">
          <button type="button">Inside action</button>
        </div>
      )}
      <button type="button">Outside target</button>
    </div>
  );
}

it('attaches no document listeners and ignores events when closed', () => {
  const addSpy = vi.spyOn(document, 'addEventListener');
  const onDismiss = vi.fn();
  render(<PopoverHarness open={false} onDismiss={onDismiss} />);

  expect(addSpy).not.toHaveBeenCalledWith('keydown', expect.any(Function));
  expect(addSpy).not.toHaveBeenCalledWith('pointerdown', expect.any(Function));

  fireEvent.keyDown(document, { key: 'Escape' });
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Outside target' }));
  expect(onDismiss).not.toHaveBeenCalled();
});

it('dismisses on Escape, prevents default, and returns focus to trigger', () => {
  const onDismiss = vi.fn();
  render(<PopoverHarness open onDismiss={onDismiss} />);

  const inside = screen.getByRole('button', { name: 'Inside action' });
  const trigger = screen.getByRole('button', { name: 'Toggle popover' });
  inside.focus();
  expect(inside).toHaveFocus();

  // Non-Escape keys do not dismiss or prevent default.
  const tabEvent = new KeyboardEvent('keydown', {
    key: 'Enter',
    bubbles: true,
    cancelable: true,
  });
  document.dispatchEvent(tabEvent);
  expect(tabEvent.defaultPrevented).toBe(false);
  expect(onDismiss).not.toHaveBeenCalled();

  const escapeEvent = new KeyboardEvent('keydown', {
    key: 'Escape',
    bubbles: true,
    cancelable: true,
  });
  document.dispatchEvent(escapeEvent);
  expect(escapeEvent.defaultPrevented).toBe(true);
  expect(onDismiss).toHaveBeenCalledTimes(1);
  expect(trigger).toHaveFocus();
});

it('ignores pointerdown inside the panel or on the trigger', () => {
  const onDismiss = vi.fn();
  render(<PopoverHarness open onDismiss={onDismiss} />);

  fireEvent.pointerDown(screen.getByRole('dialog', { name: 'Test popover' }));
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Inside action' }));
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Toggle popover' }));

  expect(onDismiss).not.toHaveBeenCalled();
});

it('dismisses on outside pointerdown without refocusing the trigger', () => {
  const onDismiss = vi.fn();
  render(<PopoverHarness open onDismiss={onDismiss} />);

  const inside = screen.getByRole('button', { name: 'Inside action' });
  const trigger = screen.getByRole('button', { name: 'Toggle popover' });
  inside.focus();

  fireEvent.pointerDown(screen.getByRole('button', { name: 'Outside target' }));
  expect(onDismiss).toHaveBeenCalledTimes(1);
  expect(trigger).not.toHaveFocus();
});

it('ignores pointerdown events with non-Node targets without throwing', () => {
  const onDismiss = vi.fn();
  render(<PopoverHarness open onDismiss={onDismiss} />);

  const syntheticEvent = new Event('pointerdown');
  Object.defineProperty(syntheticEvent, 'target', { value: window });
  expect(() => document.dispatchEvent(syntheticEvent)).not.toThrow();
  expect(onDismiss).not.toHaveBeenCalled();
});

it('keeps onDismiss fresh across rerenders without re-registering document listeners', () => {
  const addSpy = vi.spyOn(document, 'addEventListener');
  const removeSpy = vi.spyOn(document, 'removeEventListener');
  const firstDismiss = vi.fn();
  const secondDismiss = vi.fn();

  const { rerender } = render(<PopoverHarness open onDismiss={firstDismiss} />);

  const keydownAdds = () =>
    addSpy.mock.calls.filter(([type]) => type === 'keydown').length;
  const pointerAdds = () =>
    addSpy.mock.calls.filter(([type]) => type === 'pointerdown').length;

  expect(keydownAdds()).toBe(1);
  expect(pointerAdds()).toBe(1);

  rerender(<PopoverHarness open onDismiss={secondDismiss} />);

  expect(keydownAdds()).toBe(1);
  expect(pointerAdds()).toBe(1);
  expect(removeSpy).not.toHaveBeenCalledWith('keydown', expect.any(Function));
  expect(removeSpy).not.toHaveBeenCalledWith(
    'pointerdown',
    expect.any(Function),
  );

  fireEvent.pointerDown(screen.getByRole('button', { name: 'Outside target' }));
  expect(firstDismiss).not.toHaveBeenCalled();
  expect(secondDismiss).toHaveBeenCalledTimes(1);
});

it('removes document listeners on close and unmount', () => {
  const removeSpy = vi.spyOn(document, 'removeEventListener');
  const onDismiss = vi.fn();

  const { rerender, unmount } = render(
    <PopoverHarness open onDismiss={onDismiss} />,
  );

  rerender(<PopoverHarness open={false} onDismiss={onDismiss} />);
  expect(removeSpy).toHaveBeenCalledWith('keydown', expect.any(Function));
  expect(removeSpy).toHaveBeenCalledWith('pointerdown', expect.any(Function));

  removeSpy.mockClear();
  rerender(<PopoverHarness open onDismiss={onDismiss} />);
  unmount();

  expect(removeSpy).toHaveBeenCalledWith('keydown', expect.any(Function));
  expect(removeSpy).toHaveBeenCalledWith('pointerdown', expect.any(Function));

  fireEvent.keyDown(document, { key: 'Escape' });
  fireEvent.pointerDown(document.body);
  expect(onDismiss).not.toHaveBeenCalled();
});

it('ignores defaultPrevented Escape and events belonging to an open dialog above the popover', () => {
  const onDismiss = vi.fn();
  render(
    <>
      <PopoverHarness open onDismiss={onDismiss} />
      <dialog open>
        <button type="button">Dialog action</button>
      </dialog>
    </>,
  );

  // Escape while an open <dialog> is present does not dismiss the popover.
  const escapeWithDialog = new KeyboardEvent('keydown', {
    key: 'Escape',
    bubbles: true,
    cancelable: true,
  });
  document.dispatchEvent(escapeWithDialog);
  expect(escapeWithDialog.defaultPrevented).toBe(false);
  expect(onDismiss).not.toHaveBeenCalled();

  // Pointerdown inside a <dialog> does not count as an outside tap.
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Dialog action' }));
  expect(onDismiss).not.toHaveBeenCalled();

  // Close the dialog, then verify an already-prevented Escape is still ignored.
  document.querySelector('dialog')?.removeAttribute('open');
  const handledEscape = new KeyboardEvent('keydown', {
    key: 'Escape',
    bubbles: true,
    cancelable: true,
  });
  handledEscape.preventDefault();
  document.dispatchEvent(handledEscape);
  expect(onDismiss).not.toHaveBeenCalled();

  // An unhandled Escape with no open dialog dismisses normally.
  const unhandledEscape = new KeyboardEvent('keydown', {
    key: 'Escape',
    bubbles: true,
    cancelable: true,
  });
  document.dispatchEvent(unhandledEscape);
  expect(unhandledEscape.defaultPrevented).toBe(true);
  expect(onDismiss).toHaveBeenCalledTimes(1);
});
