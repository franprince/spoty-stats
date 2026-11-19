import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { spotifySrcSet } from '../../src/components/spotify-image';
import { Artwork } from '../../src/components/Artwork';
import { StoryArtwork } from '../../src/components/listening-stories/StoryArtwork';

afterEach(cleanup);

const album =
  'https://i.scdn.co/image/ab67616d0000b2737b9e5a9d697bcb8bf86a83b4';
const artist =
  'https://i.scdn.co/image/ab6761610000e5ebe431fb8ba17cdee73e4ce08a';

it('offers the smaller sizes Spotify serves for album and artist images', () => {
  expect(spotifySrcSet(album)).toBe(
    'https://i.scdn.co/image/ab67616d000048517b9e5a9d697bcb8bf86a83b4 64w, ' +
      'https://i.scdn.co/image/ab67616d00001e027b9e5a9d697bcb8bf86a83b4 300w, ' +
      `${album} 640w`,
  );
  expect(spotifySrcSet(artist)).toBe(
    'https://i.scdn.co/image/ab6761610000f178e431fb8ba17cdee73e4ce08a 160w, ' +
      'https://i.scdn.co/image/ab67616100005174e431fb8ba17cdee73e4ce08a 320w, ' +
      `${artist} 640w`,
  );
});

it('offers the 640px file for a small saved thumbnail, on any Spotify image host', () => {
  // A 300px cover saved by the oEmbed lookup, on Spotify's other image host.
  expect(
    spotifySrcSet(
      'https://image-cdn-fa.spotifycdn.com/image/ab67616d00001e027b9e5a9d697bcb8bf86a83b4',
    ),
  ).toBe(spotifySrcSet(album));
  // A 320px portrait.
  expect(
    spotifySrcSet(
      'https://i.scdn.co/image/ab67616100005174e431fb8ba17cdee73e4ce08a',
    ),
  ).toBe(spotifySrcSet(artist));
});

it('leaves other images alone', () => {
  for (const url of [
    'https://i.scdn.co/image/ab6772690000c46cca389bd3b03be11e3eb7256d',
    'https://example.com/cover.jpg',
    'https://image-cdn-fa.spotifycdn.com/image/ab6772690000c46cca389bd3b03be11e3eb7256d',
  ])
    expect(spotifySrcSet(url)).toBeUndefined();
});

it('lets catalog and story artwork pick a size from their rendered width', () => {
  render(
    <>
      <Artwork name="Ten" fallbackImage={album} linked={false} />
      <StoryArtwork name="Pearl Jam" image={artist} />
    </>,
  );
  const cover = screen.getByAltText('Ten representative cover artwork');
  expect(cover).toHaveAttribute('src', album);
  expect(cover).toHaveAttribute('srcset', spotifySrcSet(album));
  expect(cover).toHaveAttribute('sizes', 'auto, 120px');
  const portrait = screen.getByAltText(/^Pearl Jam/);
  expect(portrait).toHaveAttribute('srcset', spotifySrcSet(artist));
  expect(portrait).toHaveAttribute('sizes', 'auto, 120px');
});

it('retries a failed size with the saved URL before giving up on the picture', () => {
  const saved =
    'https://image-cdn-fa.spotifycdn.com/image/ab67616d00001e027b9e5a9d697bcb8bf86a83b4';
  render(<StoryArtwork name="Answer" image={saved} />);
  const first = screen.getByAltText(/^Answer/);
  expect(first).toHaveAttribute('srcset');
  // The size the browser picked from the inferred list fails…
  fireEvent.error(first);
  const second = screen.getByAltText(/^Answer/);
  expect(second).toHaveAttribute('src', saved);
  expect(second).not.toHaveAttribute('srcset');
  // …and only the saved URL failing as well shows the empty state.
  fireEvent.error(second);
  expect(
    screen.getByRole('img', { name: 'No saved artwork for Answer' }),
  ).toBeInTheDocument();
});
