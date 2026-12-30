import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InsightEntity } from '../../src/shared/insights';
import type { EntityDetailItem } from '../../src/shared/types';

vi.mock('../../src/components/EntityDetails', () => ({
  EntityDetails: ({
    kind,
    item,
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
    <div role="dialog" aria-label={item.name}>
      <span>
        {kind}:{item.key}:{item.artist ?? ''}:{item.uri ?? ''}:{timezone}:
        {query}
      </span>
      <button type="button" onClick={close}>
        Close details
      </button>
    </div>
  ),
}));

import { useInsightEntityDetails } from '../../src/components/useInsightEntityDetails';

const artistEntity: InsightEntity = {
  key: 'alpha',
  name: 'Alpha',
  content_type: 'music',
};

const trackEntity: InsightEntity = {
  key: 'spotify:track:intro',
  name: 'Intro',
  artist: 'Alpha',
  uri: 'spotify:track:intro',
  content_type: 'podcast',
};

const albumEntity: InsightEntity = {
  key: 'alpha:first lp',
  name: 'First LP',
  artist: 'Alpha',
  content_type: 'music',
};

function Harness({ query, timezone }: { query: string; timezone: string }) {
  const { name, dialog } = useInsightEntityDetails(query, timezone);
  return (
    <div>
      {name(artistEntity)}
      {name(trackEntity, 'track')}
      {name(albumEntity, 'album')}
      {dialog}
    </div>
  );
}

afterEach(() => {
  cleanup();
});

describe('useInsightEntityDetails', () => {
  it('defaults kind to artist, overrides content from entity.content_type, and resets on close', async () => {
    const user = userEvent.setup();
    render(
      <Harness
        query="range=28d&minimum_ms=30000&timezone=Europe%2FMadrid&content=all"
        timezone="Europe/Madrid"
      />,
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const artistButton = screen.getByRole('button', { name: 'Alpha' });
    expect(artistButton).toHaveAttribute('type', 'button');
    expect(artistButton).toHaveClass('ui-button', 'is-text');

    await user.click(artistButton);
    const artistDialog = await screen.findByRole('dialog', { name: 'Alpha' });
    expect(artistDialog).toHaveTextContent(
      'artist:alpha:::Europe/Madrid:range=28d&minimum_ms=30000&timezone=Europe%2FMadrid&content=music',
    );

    await user.click(screen.getByRole('button', { name: 'Close details' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('forwards explicit track and album kinds and maps artist and uri fields', async () => {
    const user = userEvent.setup();
    render(
      <Harness query="range=all&timezone=UTC&content=music" timezone="UTC" />,
    );

    await user.click(screen.getByRole('button', { name: 'Intro' }));
    const trackDialog = await screen.findByRole('dialog', { name: 'Intro' });
    expect(trackDialog).toHaveTextContent(
      'track:spotify:track:intro:Alpha:spotify:track:intro:UTC:range=all&timezone=UTC&content=podcast',
    );

    await user.click(screen.getByRole('button', { name: 'Close details' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'First LP' }));
    const albumDialog = await screen.findByRole('dialog', { name: 'First LP' });
    expect(albumDialog).toHaveTextContent(
      'album:alpha:first lp:Alpha::UTC:range=all&timezone=UTC&content=music',
    );
  });

  it('keeps name and dialog onClose referentially stable across dialog open and close', async () => {
    const user = userEvent.setup();
    const seenNames: Array<ReturnType<typeof useInsightEntityDetails>['name']> =
      [];
    const seenOnClose: Array<unknown> = [];

    function StabilityHarness() {
      const { name, dialog } = useInsightEntityDetails(
        'range=all&timezone=UTC&content=music',
        'UTC',
      );
      seenNames.push(name);
      seenOnClose.push(
        (dialog as { props?: { onClose?: unknown } }).props?.onClose,
      );
      return (
        <div>
          {name(artistEntity)}
          {dialog}
        </div>
      );
    }

    render(<StabilityHarness />);
    expect(seenNames).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Alpha' }));
    expect(
      await screen.findByRole('dialog', { name: 'Alpha' }),
    ).toBeInTheDocument();
    expect(seenNames).toHaveLength(2);
    expect(seenNames[1]).toBe(seenNames[0]);
    expect(seenOnClose[1]).toBe(seenOnClose[0]);

    await user.click(screen.getByRole('button', { name: 'Close details' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(seenNames).toHaveLength(3);
    expect(seenNames[2]).toBe(seenNames[0]);
    expect(seenOnClose[2]).toBe(seenOnClose[0]);
  });
});
