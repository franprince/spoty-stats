import type { PlatformFamily } from '../../shared/explore-context';

/** Words that name a television, console, speaker or the hardware behind one. */
const deviceWords = new Set([
  'tv',
  'tvos',
  'roku',
  'tizen',
  'webos',
  'bravia',
  'cast',
  'ps3',
  'ps4',
  'ps5',
  'sonos',
  'speaker',
  'soundbar',
  'echo',
  'alexa',
  'avr',
  'receiver',
  'bose',
  'denon',
  'heos',
  'yamaha',
]);
const devicePrefix =
  /^(appletv|androidtv|googletv|smarttv|firetv|chromecast|playstation|xbox)/;

/**
 * Groups an export's platform text into a device family. Only spellings seen in
 * real exports are recognized; everything else is Other rather than a guess.
 */
export function platformFamily(platform: string): PlatformFamily {
  const text = platform.trim().toLowerCase();
  // The web player names the browser's operating system after its own name.
  if (/^web[ _-]?player(?![a-z0-9])/.test(text)) return 'web';
  const words = text.split(/[^a-z0-9]+/).filter(Boolean);
  if (words.some((word) => deviceWords.has(word) || devicePrefix.test(word)))
    return 'tv';
  const [first, second] = words;
  // Other Spotify Connect partner hardware (cars, watches…) is not classified.
  if (first === 'partner') return 'other';
  if (first === 'android') return 'android';
  if (
    first === 'ios' ||
    first === 'ipados' ||
    /^(iphone|ipad|ipod)/.test(first)
  )
    return 'ios';
  if (
    first === 'osx' ||
    first === 'macos' ||
    (first === 'os' && second === 'x') ||
    (first === 'mac' && second === 'os')
  )
    return 'macos';
  if (first === 'windows' && second !== 'phone') return 'windows';
  if (first === 'linux') return 'linux';
  return 'other';
}
