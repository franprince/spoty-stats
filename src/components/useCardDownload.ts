import { useRef, useState } from 'react';
import { favoritePng } from './weekly-favorites';

export function useCardDownload(
  filename: string,
  success: string,
  size?: { width: number; height: number },
) {
  const svg = useRef<SVGSVGElement>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  async function save() {
    if (!svg.current || saving) return;
    setSaving(true);
    setMessage('');
    try {
      const blob = await favoritePng(svg.current, size);
      const anchor = document.createElement('a');
      const url = URL.createObjectURL(blob);
      try {
        anchor.href = url;
        anchor.download = filename;
        document.body.append(anchor);
        anchor.click();
        setMessage(success);
      } finally {
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'The card could not be saved. Please try again.',
      );
    } finally {
      setSaving(false);
    }
  }
  return { svg, saving, message, save };
}
