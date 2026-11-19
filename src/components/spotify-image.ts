// Spotify encodes an image's size in the first 16 characters of its id and serves
// every album and artist image at three sizes. Screens show artwork far below
// 640px, so offering the smaller copies cuts image downloads several times over.
const variants: Record<string, [prefix: string, width: number][]> = {
  ab67616d0000b273: [
    ['ab67616d00004851', 64],
    ['ab67616d00001e02', 300],
    ['ab67616d0000b273', 640],
  ],
  ab6761610000e5eb: [
    ['ab6761610000f178', 160],
    ['ab67616100005174', 320],
    ['ab6761610000e5eb', 640],
  ],
};
// Saved artwork can be any of those sizes (an oEmbed thumbnail is 300px) and
// can come from Spotify's other image hosts; one id serves every size.
const pattern =
  /^https:\/\/(?:i\.scdn\.co|image-cdn-(?:fa|ak)\.spotifycdn\.com)\/image\/([0-9a-f]{16})([0-9a-f]+)$/;
const family = new Map(
  Object.values(variants).flatMap((sizes) =>
    sizes.map(([prefix]) => [prefix, sizes] as const),
  ),
);

/**
 * A srcset of every size Spotify serves for an album or artist image, up to
 * 640px, whichever size the saved URL names: a small saved thumbnail is never
 * stretched to fill a large frame.
 */
export function spotifySrcSet(url: string): string | undefined {
  const match = url.match(pattern);
  const sizes = match && family.get(match[1]);
  if (!sizes) return undefined;
  return sizes
    .map(
      ([prefix, width]) =>
        `https://i.scdn.co/image/${prefix}${match[2]} ${width}w`,
    )
    .join(', ');
}

/**
 * Lazy images pick a size from their rendered width; `fallback` is the slot's
 * width for browsers without `sizes="auto"` (120px when not given). An eager
 * image is requested before layout, so it passes its own `sizes` list instead.
 */
export function responsiveImage(
  url: string,
  slot: { fallback?: string } | { sizes: string } = {},
) {
  const srcSet = spotifySrcSet(url);
  if (!srcSet) return {};
  return {
    srcSet,
    sizes: 'sizes' in slot ? slot.sizes : `auto, ${slot.fallback ?? '120px'}`,
  };
}
