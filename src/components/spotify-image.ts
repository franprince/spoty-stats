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
const pattern = /^https:\/\/i\.scdn\.co\/image\/([0-9a-f]{16})([0-9a-f]+)$/;

/** A srcset of the sizes Spotify serves for a 640px album or artist image. */
export function spotifySrcSet(url: string): string | undefined {
  const match = url.match(pattern);
  const sizes = match && variants[match[1]];
  if (!sizes) return undefined;
  return sizes
    .map(
      ([prefix, width]) =>
        `https://i.scdn.co/image/${prefix}${match[2]} ${width}w`,
    )
    .join(', ');
}

/** Lazy images pick a size from their rendered width; older browsers assume 120px. */
export function responsiveImage(url: string) {
  const srcSet = spotifySrcSet(url);
  return srcSet ? { srcSet, sizes: 'auto, 120px' } : {};
}
