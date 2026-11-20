import type { Milestone } from '../../shared/milestones';
import { tierOf, type Tier } from '../motion/certification';
import { favoritePng, posterLines } from '../weekly-favorites';
import { dayName } from './panel-query';
import type { Story } from './unlock-story';

// A saved image keeps one look whatever the theme: the plaque in its metal
// on the dark surface, as the record and medal look on screen.
const METAL: Record<Tier, string> = {
  bronze: '#d9925a',
  silver: '#b8c0ca',
  gold: '#e8c44f',
  archive: '#ff6a4d',
};
const TIER_NAMES: Record<Tier, string> = {
  bronze: 'Bronze',
  silver: 'Silver',
  gold: 'Gold',
  archive: 'Archive',
};
const SURFACE = '#1b181d';
const VINYL = '#121014';
const GROOVE = '#211e24';
const INK = '#f5f3ee';
const MUTED = '#a8a4ab';
const SVG = 'http://www.w3.org/2000/svg';
/** The words' column, from x=72 to x=648. */
const COLUMN = 576;

type Attributes = Record<string, string | number>;
function node(
  name: string,
  attributes: Attributes = {},
  ...children: (SVGElement | string)[]
) {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes))
    element.setAttribute(key, String(value));
  element.append(...children);
  return element;
}
const initials = (name: string) => {
  const words = name.split(/\s+/u).filter(Boolean);
  const first = Array.from(words[0] ?? '?')[0];
  if ((first.codePointAt(0) ?? 0) > 0x2e80) return first;
  return (first + (words[1] ? Array.from(words[1])[0] : '')).toUpperCase();
};

/**
 * The plaque as a 720 × 900 card, drawn for export: the record with its
 * label (the artwork, or initials), the medal, the figure in the tier's
 * metal, the name, the line, and the foot. `image` is the label's artwork.
 */
export function plaqueSvg({
  item,
  story,
  image,
  firstDay,
}: {
  item: Milestone;
  story: Story;
  image: string | null;
  firstDay: string | null;
}): SVGSVGElement {
  const tier = tierOf(item);
  const metal = METAL[tier];
  const label = item.artist?.name ?? item.track?.name ?? '';
  const svg = node('svg', {
    xmlns: SVG,
    viewBox: '0 0 720 900',
    'font-family': 'Arial, Helvetica, sans-serif',
  }) as SVGSVGElement;
  const clip = node(
    'clipPath',
    { id: 'plaque-label' },
    node('circle', { cx: 250, cy: 270, r: 74 }),
  );
  svg.append(
    node(
      'defs',
      {},
      clip,
      node(
        'radialGradient',
        { id: 'plaque-foil', cx: '0.34', cy: '0.28', r: '0.8' },
        node('stop', {
          offset: '0',
          'stop-color': '#ffffff',
          'stop-opacity': '0.85',
        }),
        node('stop', { offset: '0.46', 'stop-color': metal }),
        node('stop', {
          offset: '1',
          'stop-color': metal,
          'stop-opacity': '0.55',
        }),
      ),
    ),
    node('rect', { width: 720, height: 900, fill: VINYL }),
    node('rect', {
      x: 24,
      y: 24,
      width: 672,
      height: 852,
      rx: 36,
      fill: SURFACE,
      stroke: metal,
      'stroke-width': 4,
    }),
    node('rect', {
      x: 38,
      y: 38,
      width: 644,
      height: 824,
      rx: 26,
      fill: 'none',
      stroke: metal,
      'stroke-opacity': 0.45,
      'stroke-width': 2,
    }),
  );
  // The record, its grooves and its label.
  svg.append(node('circle', { cx: 250, cy: 270, r: 190, fill: VINYL }));
  for (let r = 96; r < 186; r += 6)
    svg.append(
      node('circle', {
        cx: 250,
        cy: 270,
        r,
        fill: 'none',
        stroke: GROOVE,
        'stroke-width': 2,
      }),
    );
  svg.append(node('circle', { cx: 250, cy: 270, r: 80, fill: metal }));
  if (image)
    svg.append(
      node('image', {
        href: image,
        x: 176,
        y: 196,
        width: 148,
        height: 148,
        'clip-path': 'url(#plaque-label)',
        preserveAspectRatio: 'xMidYMid slice',
      }),
    );
  else
    svg.append(
      node('circle', { cx: 250, cy: 270, r: 74, fill: SURFACE }),
      node(
        'text',
        {
          x: 250,
          y: 288,
          fill: metal,
          'font-size': 52,
          'font-weight': 800,
          'text-anchor': 'middle',
        },
        item.kind === 'hours' ? 'h' : initials(label),
      ),
    );
  svg.append(node('circle', { cx: 250, cy: 270, r: 6, fill: VINYL }));
  // The medal, overlapping the record.
  svg.append(
    node('circle', {
      cx: 452,
      cy: 410,
      r: 84,
      fill: 'url(#plaque-foil)',
      stroke: metal,
      'stroke-width': 6,
    }),
    node(
      'text',
      {
        x: 452,
        y: 404,
        fill: VINYL,
        'font-size': 24,
        'font-weight': 700,
        'text-anchor': 'middle',
      },
      TIER_NAMES[tier],
    ),
    node(
      'text',
      {
        x: 452,
        y: 448,
        fill: VINYL,
        'font-size': 44,
        'font-weight': 800,
        'text-anchor': 'middle',
      },
      story.pill,
    ),
  );
  // The words.
  const figure = story.figure + (story.suffix ?? '');
  svg.append(
    node(
      'text',
      {
        x: 72,
        y: 620,
        fill: metal,
        'font-size': Math.min(120, COLUMN / (figure.length * 0.62)),
        'font-weight': 800,
        'letter-spacing': -2,
      },
      figure,
    ),
    node('text', { x: 72, y: 664, fill: MUTED, 'font-size': 26 }, story.unit),
  );
  let y = 664;
  if (story.name)
    for (const line of posterLines(story.name, COLUMN / 44))
      svg.append(
        node(
          'text',
          {
            x: 72,
            y: (y += 50),
            fill: INK,
            'font-size': 44,
            'font-weight': 800,
          },
          line,
        ),
      );
  if (story.by)
    svg.append(
      node(
        'text',
        { x: 72, y: (y += 36), fill: MUTED, 'font-size': 24 },
        story.by,
      ),
    );
  // The line takes what room is left above the foot's rule.
  for (const line of posterLines(story.line, COLUMN / 22, 3)) {
    if (y + 34 > 790) break;
    svg.append(
      node('text', { x: 72, y: (y += 34), fill: INK, 'font-size': 22 }, line),
    );
  }
  svg.append(
    node('path', { d: 'M72 812H648', stroke: INK, 'stroke-opacity': 0.12 }),
    node(
      'text',
      { x: 72, y: 846, fill: INK, 'font-size': 24, 'font-weight': 800 },
      'Music Stats',
    ),
    node(
      'text',
      { x: 648, y: 846, fill: MUTED, 'font-size': 20, 'text-anchor': 'end' },
      firstDay ? `Recorded since ${dayName(firstDay)}` : '',
    ),
  );
  return svg;
}

/**
 * Save the plaque as a 1080 × 1350 PNG. When the artwork cannot be
 * downloaded, it saves the plaque with an initials label instead and answers
 * true.
 */
export async function savePlaque(card: {
  item: Milestone;
  story: Story;
  image: string | null;
  firstDay: string | null;
}): Promise<boolean> {
  const size = { width: 1080, height: 1350 };
  let blob: Blob;
  let sleeve = false;
  try {
    blob = await favoritePng(plaqueSvg(card), size);
  } catch (first) {
    if (!card.image) throw first;
    blob = await favoritePng(plaqueSvg({ ...card, image: null }), size);
    sleeve = true;
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `music-stats-${card.item.id.replace(/[^\p{L}\p{N}]+/gu, '-')}.png`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return sleeve;
}
