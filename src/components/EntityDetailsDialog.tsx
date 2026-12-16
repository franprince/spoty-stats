import { Suspense } from 'react';
import type { CatalogKind, EntityDetailItem } from '../shared/types';
import { lazyWithRetry } from '../lib/lazy-recovery';
import { ErrorBoundary } from './ui';

const EntityDetails = lazyWithRetry(
  () =>
    import('./EntityDetails').then((module) => ({
      default: module.EntityDetails,
    })),
  { key: 'entity-details' },
);

/** The entity to display in the details dialog. */
export type EntityDetailTarget = {
  kind: CatalogKind;
  item: EntityDetailItem;
};

/**
 * Shared lazy boundary for the listening-details dialog. Loads `EntityDetails`
 * on demand, renders nothing when `detail` is `null`, and announces loading
 * consistently across every view.
 */
export function EntityDetailsDialog({
  detail,
  query,
  timezone,
  onClose,
}: {
  detail: EntityDetailTarget | null;
  query: string;
  timezone: string;
  onClose: () => void;
}) {
  if (!detail) return null;
  return (
    <ErrorBoundary
      tier="widget"
      name="Listening details"
      resetKey={`${detail.kind}:${detail.item.key}`}
      onDismiss={onClose}
    >
      <Suspense fallback={<p role="status">Loading listening details…</p>}>
        <EntityDetails
          kind={detail.kind}
          item={detail.item}
          query={query}
          timezone={timezone}
          close={onClose}
        />
      </Suspense>
    </ErrorBoundary>
  );
}
