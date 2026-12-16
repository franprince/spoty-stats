import { lazy, Suspense } from 'react';
import type { CatalogKind, EntityDetailItem } from '../shared/types';

const EntityDetails = lazy(() =>
  import('./EntityDetails').then((module) => ({
    default: module.EntityDetails,
  })),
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
    <Suspense fallback={<p role="status">Loading listening details…</p>}>
      <EntityDetails
        kind={detail.kind}
        item={detail.item}
        query={query}
        timezone={timezone}
        close={onClose}
      />
    </Suspense>
  );
}
