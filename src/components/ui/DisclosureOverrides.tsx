import type { RefObject } from 'react';
import { Button } from './Button';

// eslint-disable-next-line react-refresh/only-export-components -- shared disclosure override formatter
export function formatDisclosureOverrides(overrides: readonly string[]): {
  count: number;
  summary: string;
} {
  return {
    count: overrides.length,
    summary: overrides.join(' · '),
  };
}

/** Inline count badge for active disclosure overrides. */
export function DisclosureOverrideBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return <span className="ui-disclosure-badge">{count} changed</span>;
}

/** Quiet compact footer button that resets disclosure overrides and returns focus to `<summary>`. */
export function DisclosureResetFooter({
  count,
  onReset,
  summaryRef,
}: {
  count: number;
  onReset: () => void;
  summaryRef: RefObject<HTMLElement | null>;
}) {
  if (count <= 0) return null;
  return (
    <div className="ui-disclosure-reset-footer">
      <Button
        variant="quiet"
        size="compact"
        onClick={() => {
          onReset();
          summaryRef.current?.focus();
        }}
      >
        Reset to defaults
      </Button>
    </div>
  );
}
