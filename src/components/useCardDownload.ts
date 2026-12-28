import { useRef, useState } from 'react';
import {
  downloadBlob,
  exportSvgWithFallback,
  stripSvgImages,
  type ExportDimensions,
} from './card-export';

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
        () => (current.querySelector('image') ? stripSvgImages(current) : null),
      );
      downloadBlob(blob, filename);
      setMessage(usedFallback ? DEFAULT_FALLBACK_MESSAGE : success);
    } catch (reason) {
      setError(defaultError(reason));
    } finally {
      setSaving(false);
    }
  }
  return { svg, saving, message, error, save };
}
