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

const defaultError = (error: unknown) =>
  error instanceof Error
    ? error.message
    : 'The card could not be saved. Please try again.';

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
    try {
      const { blob, usedFallback } = await exportSvgWithFallback(
        current,
        size,
        options?.fallbackOnImageError
          ? () =>
              current.querySelector('image') ? stripSvgImages(current) : null
          : undefined,
      );
      downloadBlob(blob, filename);
      setMessage(
        usedFallback && options?.fallbackMessage
          ? options.fallbackMessage
          : success,
      );
    } catch (reason) {
      setError((options?.formatError ?? defaultError)(reason));
    } finally {
      setSaving(false);
    }
  }
  return { svg, saving, message, error, save };
}
