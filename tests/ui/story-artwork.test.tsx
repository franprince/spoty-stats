import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { StoryArtwork } from '../../src/components/listening-stories/StoryArtwork';

afterEach(cleanup);

it('renders the disc icon and initials in the default fallback state', () => {
  const { container } = render(<StoryArtwork name="Pearl Jam" />);
  const root = container.querySelector('.story-artwork');
  expect(root).toBeInTheDocument();
  expect(root).not.toHaveClass('story-artwork-compact');

  const fallback = screen.getByRole('img', {
    name: 'No saved artwork for Pearl Jam',
  });
  expect(fallback).toHaveClass('story-artwork-empty');
  expect(fallback.querySelector('svg[aria-hidden="true"]')).toBeInTheDocument();

  const initials = fallback.querySelector('.story-artwork-initials');
  expect(initials).toHaveTextContent('PE');
});

it('renders centered initials without the disc icon in compact fallback mode', () => {
  const { container } = render(
    <StoryArtwork name="坂道" className="story-custom" compact />,
  );
  const root = container.querySelector('.story-artwork');
  expect(root).toHaveClass('story-artwork-compact', 'story-custom');

  const fallback = screen.getByRole('img', {
    name: 'No saved artwork for 坂道',
  });
  expect(fallback).toHaveClass('story-artwork-empty');
  expect(fallback.querySelector('svg')).toBeNull();

  const initials = fallback.querySelector('.story-artwork-initials');
  expect(initials).toHaveTextContent('坂道');
});

it('preserves accented Latin initials and falls back to compact initials on image error', () => {
  const { container } = render(
    <StoryArtwork
      name="Édith Piaf"
      image="https://example.com/missing.jpg"
      compact
    />,
  );
  const img = screen.getByAltText(/^Édith Piaf/);
  fireEvent.error(img);

  const root = container.querySelector('.story-artwork');
  expect(root).toHaveClass('story-artwork-compact');

  const fallback = screen.getByRole('img', {
    name: 'No saved artwork for Édith Piaf',
  });
  expect(fallback.querySelector('svg')).toBeNull();
  expect(fallback.querySelector('.story-artwork-initials')).toHaveTextContent(
    'ÉD',
  );
});
