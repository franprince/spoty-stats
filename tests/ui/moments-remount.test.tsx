import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';

// Stateful stand-ins: a picked day or an open detail is local state.
function Picker({ label }: { label: string }) {
  const [picked, setPicked] = useState(false);
  return (
    <button type="button" onClick={() => setPicked(true)}>
      {picked ? `${label} picked` : `Pick ${label}`}
    </button>
  );
}
vi.mock('../../src/components/moments/OnThisDay', () => ({
  OnThisDay: () => <Picker label="day" />,
}));
vi.mock('../../src/components/moments/Milestones', () => ({
  Milestones: () => <Picker label="milestone" />,
}));

const { Moments } = await import('../../src/components/moments/Moments');

afterEach(cleanup);

describe('Moments sections', () => {
  it('start afresh when the period or filters change', async () => {
    const user = userEvent.setup();
    const props = {
      section: 'on-this-day',
      timezone: 'UTC',
      onSection: () => {},
    };
    const { rerender } = render(<Moments {...props} query="range=all" />);
    await user.click(screen.getByRole('button', { name: 'Pick day' }));
    expect(screen.getByRole('button', { name: 'day picked' })).toBeVisible();

    rerender(<Moments {...props} query="range=year" />);
    expect(screen.getByRole('button', { name: 'Pick day' })).toBeVisible();
  });

  it('keep their state while the selection stays the same', async () => {
    const user = userEvent.setup();
    const props = {
      section: 'milestones',
      timezone: 'UTC',
      query: 'range=all',
      onSection: () => {},
    };
    const { rerender } = render(<Moments {...props} />);
    await user.click(screen.getByRole('button', { name: 'Pick milestone' }));
    rerender(<Moments {...props} />);
    expect(
      screen.getByRole('button', { name: 'milestone picked' }),
    ).toBeVisible();
  });
});
