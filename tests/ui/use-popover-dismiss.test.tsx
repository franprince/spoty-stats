import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  useControllableOpen,
  usePopoverDismiss,
} from '../../src/components/ui';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function PopoverHarness({
  open,
  onDismiss,
  dialog = false,
}: {
  open: boolean;
  onDismiss: () => void;
  dialog?: boolean;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  usePopoverDismiss(open, panelRef, triggerRef, onDismiss);
  // A control inside the panel that handles its own Escape.
  const swallowEscape = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape') event.preventDefault();
  };
  return (
    <div>
      <button ref={triggerRef} type="button">
        Toggle popover
      </button>
      {open && (
        <div ref={panelRef} role="group" aria-label="Test popover">
          <button type="button">Inside action</button>
          <input aria-label="Handles Escape" onKeyDown={swallowEscape} />
        </div>
      )}
      <button type="button">Outside target</button>
      {dialog && (
        <dialog open aria-label="Details above">
          <button type="button">Dialog action</button>
        </dialog>
      )}
    </div>
  );
}

it('attaches no document listeners and ignores events when closed', async () => {
  const user = userEvent.setup();
  const addSpy = vi.spyOn(document, 'addEventListener');
  const onDismiss = vi.fn();
  render(<PopoverHarness open={false} onDismiss={onDismiss} />);

  expect(addSpy).not.toHaveBeenCalledWith('keydown', expect.any(Function));
  expect(addSpy).not.toHaveBeenCalledWith('pointerdown', expect.any(Function));

  await user.keyboard('{Escape}');
  await user.click(screen.getByRole('button', { name: 'Outside target' }));
  expect(onDismiss).not.toHaveBeenCalled();
});

it('dismisses on Escape and returns focus to the trigger', async () => {
  const user = userEvent.setup();
  const onDismiss = vi.fn();
  render(<PopoverHarness open onDismiss={onDismiss} />);

  await user.click(screen.getByRole('button', { name: 'Inside action' }));
  await user.keyboard('{Enter}');
  expect(onDismiss).not.toHaveBeenCalled();

  await user.keyboard('{Escape}');
  expect(onDismiss).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Toggle popover' })).toHaveFocus();
});

it('ignores taps inside the panel or on the trigger', async () => {
  const user = userEvent.setup();
  const onDismiss = vi.fn();
  render(<PopoverHarness open onDismiss={onDismiss} />);

  await user.click(screen.getByRole('button', { name: 'Inside action' }));
  await user.click(screen.getByRole('button', { name: 'Toggle popover' }));

  expect(onDismiss).not.toHaveBeenCalled();
});

it('dismisses on an outside tap without refocusing the trigger', async () => {
  const user = userEvent.setup();
  const onDismiss = vi.fn();
  render(<PopoverHarness open onDismiss={onDismiss} />);

  const outside = screen.getByRole('button', { name: 'Outside target' });
  await user.click(outside);
  expect(onDismiss).toHaveBeenCalledTimes(1);
  expect(outside).toHaveFocus();
});

it('ignores an Escape that something inside already handled', async () => {
  const user = userEvent.setup();
  const onDismiss = vi.fn();
  render(<PopoverHarness open onDismiss={onDismiss} />);

  const input = screen.getByRole('textbox', { name: 'Handles Escape' });
  await user.click(input);
  await user.keyboard('{Escape}');
  expect(onDismiss).not.toHaveBeenCalled();
  expect(input).toHaveFocus();
});

it('leaves Escape to an open dialog above the popover', async () => {
  const user = userEvent.setup();
  const onDismiss = vi.fn();
  const { rerender } = render(
    <PopoverHarness open onDismiss={onDismiss} dialog />,
  );

  // From inside the dialog and from outside it alike.
  await user.click(screen.getByRole('button', { name: 'Dialog action' }));
  await user.keyboard('{Escape}');
  await user.click(screen.getByRole('button', { name: 'Inside action' }));
  await user.keyboard('{Escape}');
  expect(onDismiss).not.toHaveBeenCalled();

  // With the dialog gone, Escape dismisses again.
  rerender(<PopoverHarness open onDismiss={onDismiss} />);
  await user.keyboard('{Escape}');
  expect(onDismiss).toHaveBeenCalledTimes(1);
});

it('ignores taps inside a dialog above the popover', async () => {
  const user = userEvent.setup();
  const onDismiss = vi.fn();
  render(<PopoverHarness open onDismiss={onDismiss} dialog />);

  await user.click(screen.getByRole('button', { name: 'Dialog action' }));
  await user.click(screen.getByRole('dialog', { name: 'Details above' }));
  expect(onDismiss).not.toHaveBeenCalled();

  // A tap outside both still dismisses while the dialog is open.
  await user.click(screen.getByRole('button', { name: 'Outside target' }));
  expect(onDismiss).toHaveBeenCalledTimes(1);
});

it('keeps onDismiss fresh across rerenders without re-registering document listeners', async () => {
  const user = userEvent.setup();
  const addSpy = vi.spyOn(document, 'addEventListener');
  const removeSpy = vi.spyOn(document, 'removeEventListener');
  const firstDismiss = vi.fn();
  const secondDismiss = vi.fn();

  const { rerender } = render(<PopoverHarness open onDismiss={firstDismiss} />);
  const adds = (type: string) =>
    addSpy.mock.calls.filter(([t]) => t === type).length;
  expect(adds('keydown')).toBe(1);
  expect(adds('pointerdown')).toBe(1);

  rerender(<PopoverHarness open onDismiss={secondDismiss} />);
  expect(adds('keydown')).toBe(1);
  expect(adds('pointerdown')).toBe(1);
  expect(removeSpy).not.toHaveBeenCalledWith('keydown', expect.any(Function));
  expect(removeSpy).not.toHaveBeenCalledWith(
    'pointerdown',
    expect.any(Function),
  );

  await user.click(screen.getByRole('button', { name: 'Outside target' }));
  expect(firstDismiss).not.toHaveBeenCalled();
  expect(secondDismiss).toHaveBeenCalledTimes(1);
});

it('removes document listeners on close and unmount', async () => {
  const user = userEvent.setup();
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

  await user.keyboard('{Escape}');
  await user.click(document.body);
  expect(onDismiss).not.toHaveBeenCalled();
});

function ControllableHarness({
  open: controlledOpen,
  onOpenChange,
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useControllableOpen(controlledOpen, onOpenChange);
  return (
    <div>
      <output data-testid="open-state">{String(open)}</output>
      <button type="button" onClick={() => setOpen(!open)}>
        Toggle state
      </button>
      <button type="button" onClick={() => setOpen(true)}>
        Force open
      </button>
      <button type="button" onClick={() => setOpen(false)}>
        Force close
      </button>
    </div>
  );
}

it('manages uncontrolled open state and notifies onOpenChange', async () => {
  const user = userEvent.setup();
  const onOpenChange = vi.fn();
  render(<ControllableHarness onOpenChange={onOpenChange} />);

  const state = screen.getByTestId('open-state');
  const toggle = screen.getByRole('button', { name: 'Toggle state' });

  expect(state).toHaveTextContent('false');

  await user.click(toggle);
  expect(state).toHaveTextContent('true');
  expect(onOpenChange).toHaveBeenNthCalledWith(1, true);

  await user.click(toggle);
  expect(state).toHaveTextContent('false');
  expect(onOpenChange).toHaveBeenNthCalledWith(2, false);
});

it('gives controlledOpen precedence over internal state and notifies onOpenChange', async () => {
  const user = userEvent.setup();
  const onOpenChange = vi.fn();
  const { rerender } = render(
    <ControllableHarness open={false} onOpenChange={onOpenChange} />,
  );

  const state = screen.getByTestId('open-state');
  expect(state).toHaveTextContent('false');

  await user.click(screen.getByRole('button', { name: 'Force open' }));
  expect(state).toHaveTextContent('false');
  expect(onOpenChange).toHaveBeenNthCalledWith(1, true);

  rerender(<ControllableHarness open onOpenChange={onOpenChange} />);
  expect(state).toHaveTextContent('true');

  await user.click(screen.getByRole('button', { name: 'Force close' }));
  expect(state).toHaveTextContent('true');
  expect(onOpenChange).toHaveBeenNthCalledWith(2, false);

  rerender(<ControllableHarness open={false} onOpenChange={onOpenChange} />);
  expect(state).toHaveTextContent('false');
});
