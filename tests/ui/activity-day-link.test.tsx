import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { expect, it, vi } from 'vitest';
import { ActivityDayLink } from '../../src/components/ui';

it('renders a compact link targeting a single day in Activity with all content types', () => {
  render(<ActivityDayLink day="2024-03-14" />);
  const link = screen.getByRole('link', { name: 'View in Activity' });
  expect(link).toHaveAttribute(
    'href',
    '?tab=data&section=activity&range=custom&from=2024-03-14&to=2024-03-14&content=all',
  );
  expect(link).toHaveClass('ui-button', 'is-link', 'is-compact');
});

it('keeps the full visible label at the start and appends the date when includeDayInAccessibleName is set', () => {
  const { rerender } = render(
    <ActivityDayLink
      day="2024-03-14"
      includeDayInAccessibleName
      className="custom-activity-link"
    />,
  );
  const defaultLink = screen.getByRole('link', {
    name: 'View in Activity for 2024-03-14',
  });
  const defaultVisible = defaultLink.textContent?.trim() ?? '';
  const defaultAria = defaultLink.getAttribute('aria-label') ?? '';
  expect(defaultVisible).toBe('View in Activity');
  expect(defaultAria.startsWith(defaultVisible)).toBe(true);
  expect(defaultAria.endsWith('2024-03-14')).toBe(true);
  expect(defaultLink).toHaveClass('custom-activity-link');

  rerender(
    <ActivityDayLink
      day="2024-03-14"
      label="Open day"
      includeDayInAccessibleName
      className="custom-activity-link"
    />,
  );
  const customLink = screen.getByRole('link', {
    name: 'Open day for 2024-03-14',
  });
  const customVisible = customLink.textContent?.trim() ?? '';
  const customAria = customLink.getAttribute('aria-label') ?? '';
  expect(customVisible).toBe('Open day');
  expect(customAria.startsWith(customVisible)).toBe(true);
  expect(customAria.endsWith('2024-03-14')).toBe(true);
});

it('renders nothing when day is not a valid ISO date', () => {
  for (const invalid of ['', '2024-99-99', '2024-02-30', 'not-a-date']) {
    const { container, unmount } = render(<ActivityDayLink day={invalid} />);
    expect(container.firstChild).toBeNull();
    unmount();
  }
});

it('intercepts plain left-clicks while letting modified and middle clicks follow href natively', () => {
  const onOpenActivityDay = vi.fn();
  render(
    <ActivityDayLink day="2024-03-14" onOpenActivityDay={onOpenActivityDay} />,
  );
  const link = screen.getByRole('link', { name: 'View in Activity' });

  for (const init of [
    { ctrlKey: true, button: 0 },
    { metaKey: true, button: 0 },
    { shiftKey: true, button: 0 },
    { altKey: true, button: 0 },
    { button: 1 },
  ]) {
    const event = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      ...init,
    });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  }
  expect(onOpenActivityDay).not.toHaveBeenCalled();

  const plainClick = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    button: 0,
  });
  link.dispatchEvent(plainClick);
  expect(plainClick.defaultPrevented).toBe(true);
  expect(onOpenActivityDay).toHaveBeenCalledTimes(1);
  expect(onOpenActivityDay).toHaveBeenCalledWith('2024-03-14');
});

it('leaves plain left-click default behavior intact when onOpenActivityDay is omitted', () => {
  render(<ActivityDayLink day="2024-03-14" />);
  const link = screen.getByRole('link', { name: 'View in Activity' });
  const plainClick = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    button: 0,
  });
  link.dispatchEvent(plainClick);
  expect(plainClick.defaultPrevented).toBe(false);
});
