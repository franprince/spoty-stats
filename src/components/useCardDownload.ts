import { useRef, useState } from 'react';
import {
  downloadBlob,
  exportSvgWithFallback,
  stripSvgImages,
  type ExportDimensions,
} from './card-export';

export type CardDownloadOptions = {
  fallbackOnImageError?: boolean;
  fallbackMessage?: string;
  formatError?: (error: unknown) => string;
};

const DEFAULT_FALLBACK_MESSAGE =
  'Card saved with the record sleeve: the artwork could not be downloaded.';

const defaultError = (error: unknown) =>
  error instanceof Error && error.name === 'Error'
    ? error.message
    : 'This browser could not export the card. Try another browser.';

export function useCardDownload(
  filename: string,
  success: string,
  size?: ExportDimensions,
  options?: CardDownloadOptions,
) {
  const svg = useRef<SVGSVGElement>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  async function save() {
    const current = svg.current;
    if (!current || saving) return;
    setSaving(true);
    setMessage('');
    setError('');
    const fallbackOnImageError = options?.fallbackOnImageError ?? true;
    const fallbackMessage =
      options?.fallbackMessage ?? DEFAULT_FALLBACK_MESSAGE;
    try {
      const { blob, usedFallback } = await exportSvgWithFallback(
        current,
        size,
        fallbackOnImageError
          ? () =>
              current.querySelector('image') ? stripSvgImages(current) : null
          : undefined,
      );
      downloadBlob(blob, filename);
      setMessage(usedFallback && fallbackMessage ? fallbackMessage : success);
    } catch (reason) {
      setError((options?.formatError ?? defaultError)(reason));
    } finally {
      setSaving(false);
    }
  }
  return { svg, saving, message, error, save };
}
