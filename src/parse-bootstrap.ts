import { isRecord } from './shared/guards';

/**
 * Safely parses an inline JSON bootstrap script element and removes it from
 * the DOM. Returns `null` if the element is absent or contains invalid JSON.
 */
export function parseBootstrap<T extends object>(
  element: HTMLElement | null,
): T | null {
  if (!element) return null;
  const raw = element.textContent ?? '';
  element.remove();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isRecord(parsed)) {
      return parsed as T;
    }
    return null;
  } catch {
    return null;
  }
}
