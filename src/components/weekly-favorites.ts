import { formatCalendarMonthDay } from '../shared/format';
import { CARD_PALETTES } from './card-palettes';

/** Keep date-only labels independent of the browser's local timezone. */
/** The four card inks, lavender, lime, peach and sky blue. */
export const favoriteAccents = Object.values(CARD_PALETTES);

export function favoriteWeekLabel(week: string) {
  const first = new Date(`${week}T12:00:00Z`);
  if (Number.isNaN(first.getTime())) return week;
  const last = new Date(first);
  last.setUTCDate(last.getUTCDate() + 6);
  return `${formatCalendarMonthDay(week)} – ${formatCalendarMonthDay(last.toISOString().slice(0, 10))}, ${last.getUTCFullYear()}`;
}

/** Conservative glyph widths also leave room for Japanese and other wide scripts. */
export function posterLines(value: string, limit: number, maximum = 2) {
  const lines: string[] = [];
  let line = '';
  let width = 0;
  const characters = Array.from(value.replace(/\s+/gu, ' ').trim());
  for (let i = 0; i < characters.length; i++) {
    const char = characters[i];
    const size =
      (char.codePointAt(0) ?? 0) > 0x024f
        ? 1
        : /[MW@%]/u.test(char)
          ? 0.9
          : 0.6;
    if (width + size > limit && line) {
      if (lines.length === maximum - 1) {
        lines.push(`${line.trimEnd()}…`);
        return lines;
      }
      // Prefer a word boundary, retaining the rest for the next line.
      const space = line.lastIndexOf(' ');
      if (space > line.length / 2) {
        i -= Array.from(line.slice(space)).length;
        line = line.slice(0, space);
      } else i--;
      lines.push(line.trim());
      line = '';
      width = 0;
      continue;
    }
    line += char;
    width += size;
  }
  if (line) lines.push(line.trim());
  return lines.length ? lines : ['Untitled'];
}

function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('The artwork could not be read.'));
    reader.readAsDataURL(blob);
  });
}

/** Rasterize the same SVG shown on screen, embedding artwork before export. */
export async function favoritePng(
  svg: SVGSVGElement,
  dimensions = { width: 1080, height: 1350 },
): Promise<Blob> {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(dimensions.width));
  clone.setAttribute('height', String(dimensions.height));
  for (const image of clone.querySelectorAll('image')) {
    const href = image.getAttribute('href');
    if (!href || href.startsWith('data:')) continue;
    const response = await fetch(href, {
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok)
      throw new Error('The artwork could not be downloaded. Please try again.');
    image.setAttribute('href', await readDataUrl(await response.blob()));
  }
  const url = URL.createObjectURL(
    new Blob([new XMLSerializer().serializeToString(clone)], {
      type: 'image/svg+xml;charset=utf-8',
    }),
  );
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () =>
        reject(new Error('The card could not be rendered. Please try again.'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = dimensions.width;
    canvas.height = dimensions.height;
    const context = canvas.getContext('2d');
    if (!context)
      throw new Error('Image export is unavailable in this browser.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) =>
          blob
            ? resolve(blob)
            : reject(new Error('The card could not be saved.')),
        'image/png',
      );
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
