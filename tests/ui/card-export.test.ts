import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CARD_PALETTES,
  downloadBlob,
  exportSvgWithFallback,
  stripSvgImages,
} from '../../src/components/card-export';
import { savePlaque } from '../../src/components/moments/plaque-card';
import * as exporter from '../../src/components/weekly-favorites';
import type { Milestone } from '../../src/shared/milestones';
import type { Story } from '../../src/components/moments/unlock-story';

const SVG_NS = 'http://www.w3.org/2000/svg';

function makeSvg(withImage: boolean): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  const circle = document.createElementNS(SVG_NS, 'circle');
  circle.setAttribute('r', '10');
  svg.append(circle);
  if (withImage) {
    const image = document.createElementNS(SVG_NS, 'image');
    image.setAttribute('href', 'https://i.scdn.co/image/test');
    svg.append(image);
  }
  return svg;
}

const sampleMilestone: Milestone = {
  id: 'artist:alpha:100',
  kind: 'artist',
  threshold: 100,
  reached_at: '2025-02-14T12:00:00Z',
  artist: { key: 'alpha', name: 'Alpha' },
};

const sampleStory: Story = {
  spoken: 'Alpha reached 100 listens.',
  plain: 'Alpha reached 100 listens.',
  pill: '100',
  figure: '100',
  unit: 'counted listens',
  name: 'Alpha',
  line: 'Reached on Feb 14, 2025.',
};

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(URL, 'createObjectURL');
  Reflect.deleteProperty(URL, 'revokeObjectURL');
  vi.restoreAllMocks();
});

describe('CARD_PALETTES', () => {
  it('defines the four accent palettes and derives favoriteAccents from them', () => {
    expect(CARD_PALETTES).toEqual({
      Lavender: '#d4bdff',
      Lime: '#d8f577',
      Peach: '#ffbd97',
      'Sky blue': '#a9dce9',
    });
    expect(exporter.favoriteAccents).toEqual(Object.values(CARD_PALETTES));
  });
});

describe('downloadBlob', () => {
  it('downloads via a temporary anchor, removes it, and revokes the URL after 1000ms', () => {
    vi.useFakeTimers();
    const createObjectURL = vi.fn(() => 'blob:test-card');
    const revokeObjectURL = vi.fn();
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;

    let downloadedName = '';
    let downloadedHref = '';
    let connectedDuringClick = false;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloadedName = this.download;
      downloadedHref = this.href;
      connectedDuringClick = this.isConnected;
    });

    const blob = new Blob(['png'], { type: 'image/png' });
    downloadBlob(blob, 'music-stats-test.png');

    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(connectedDuringClick).toBe(true);
    expect(downloadedName).toBe('music-stats-test.png');
    expect(downloadedHref).toBe('blob:test-card');
    expect(document.querySelector('a')).toBeNull();
    expect(revokeObjectURL).not.toHaveBeenCalled();

    vi.advanceTimersByTime(999);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:test-card');
  });

  it('cleans up the anchor and revokes the URL even if click throws', () => {
    vi.useFakeTimers();
    URL.createObjectURL = vi.fn(() => 'blob:failed-click');
    const revokeObjectURL = vi.fn();
    URL.revokeObjectURL = revokeObjectURL;

    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
      throw new Error('click blocked');
    });

    expect(() =>
      downloadBlob(new Blob(['png'], { type: 'image/png' }), 'blocked.png'),
    ).toThrow('click blocked');

    expect(document.querySelector('a')).toBeNull();
    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith(
      'blob:failed-click',
    );
  });
});

describe('stripSvgImages', () => {
  it('removes image nodes on a clone without mutating the original SVG', () => {
    const svg = makeSvg(true);
    const stripped = stripSvgImages(svg);

    expect(stripped).not.toBe(svg);
    expect(stripped.querySelector('image')).toBeNull();
    expect(stripped.querySelector('circle')).not.toBeNull();
    expect(svg.querySelector('image')).not.toBeNull();
  });
});

describe('exportSvgWithFallback', () => {
  it('returns usedFallback=false when the primary export succeeds', async () => {
    const blob = new Blob(['ok'], { type: 'image/png' });
    const png = vi.spyOn(exporter, 'favoritePng').mockResolvedValue(blob);
    const svg = makeSvg(true);
    const fallback = vi.fn(() => stripSvgImages(svg));

    const result = await exportSvgWithFallback(
      svg,
      { width: 1080, height: 1350 },
      fallback,
    );

    expect(result).toEqual({ blob, usedFallback: false });
    expect(png).toHaveBeenCalledExactlyOnceWith(svg, {
      width: 1080,
      height: 1350,
    });
    expect(fallback).not.toHaveBeenCalled();
  });

  it('retries with fallbackSvg and returns usedFallback=true when primary export fails', async () => {
    const fallbackBlob = new Blob(['fallback'], { type: 'image/png' });
    const png = vi
      .spyOn(exporter, 'favoritePng')
      .mockRejectedValueOnce(new Error('artwork failed'))
      .mockResolvedValueOnce(fallbackBlob);
    const svg = makeSvg(true);

    const result = await exportSvgWithFallback(
      svg,
      { width: 1080, height: 1350 },
      () => stripSvgImages(svg),
    );

    expect(result).toEqual({ blob: fallbackBlob, usedFallback: true });
    expect(png).toHaveBeenCalledTimes(2);
    expect(png.mock.calls[1][0].querySelector('image')).toBeNull();
  });

  it('rethrows the primary error when no fallback SVG is returned', async () => {
    const png = vi
      .spyOn(exporter, 'favoritePng')
      .mockRejectedValue(new Error('primary failure'));
    const svg = makeSvg(false);

    await expect(
      exportSvgWithFallback(svg, { width: 1080, height: 1350 }, () => null),
    ).rejects.toThrow('primary failure');
    expect(png).toHaveBeenCalledTimes(1);
  });
});

describe('savePlaque', () => {
  it('returns false on normal export and true when initials fallback runs', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:plaque');
    URL.revokeObjectURL = vi.fn();
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });

    const png = vi
      .spyOn(exporter, 'favoritePng')
      .mockResolvedValueOnce(new Blob(['png'], { type: 'image/png' }));

    const first = await savePlaque({
      item: sampleMilestone,
      story: sampleStory,
      image: 'https://i.scdn.co/image/alpha',
      firstDay: '2020-01-01',
    });
    expect(first).toBe(false);
    expect(names).toEqual(['music-stats-artist-alpha-100.png']);

    png
      .mockRejectedValueOnce(new Error('host refused'))
      .mockResolvedValueOnce(new Blob(['fallback'], { type: 'image/png' }));

    const second = await savePlaque({
      item: sampleMilestone,
      story: sampleStory,
      image: 'https://i.scdn.co/image/alpha',
      firstDay: '2020-01-01',
    });
    expect(second).toBe(true);
    expect(png.mock.calls[2][0].querySelector('image')).toBeNull();
  });

  it('rethrows without retrying when the plaque has no artwork image', async () => {
    const png = vi
      .spyOn(exporter, 'favoritePng')
      .mockRejectedValue(new Error('canvas unavailable'));

    await expect(
      savePlaque({
        item: sampleMilestone,
        story: sampleStory,
        image: null,
        firstDay: '2020-01-01',
      }),
    ).rejects.toThrow('canvas unavailable');
    expect(png).toHaveBeenCalledTimes(1);
  });
});
