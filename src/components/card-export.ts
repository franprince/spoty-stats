import { favoritePng } from './weekly-favorites';
export { CARD_PALETTES, type CardPalette } from './card-palettes';

export type ExportDimensions = {
  width: number;
  height: number;
};

export type ExportSvgResult = {
  blob: Blob;
  usedFallback: boolean;
};

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  try {
    anchor.href = url;
    anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function stripSvgImages(svg: SVGSVGElement): SVGSVGElement {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  for (const node of clone.querySelectorAll('image')) node.remove();
  return clone;
}

export async function exportSvgWithFallback(
  svg: SVGSVGElement,
  dimensions?: ExportDimensions,
  fallbackSvg?: () => SVGSVGElement | null,
): Promise<ExportSvgResult> {
  try {
    const blob = await favoritePng(svg, dimensions);
    return { blob, usedFallback: false };
  } catch (first) {
    const fallback = fallbackSvg?.();
    if (!fallback) throw first;
    const blob = await favoritePng(fallback, dimensions);
    return { blob, usedFallback: true };
  }
}
