import { lazy, Suspense } from 'react';
import type { Detail } from './entity-detail';

const EntityDetails = lazy(() =>
  import('../EntityDetails').then((module) => ({
    default: module.EntityDetails,
  })),
);

/**
 * An artist's, album's or song's details, opened from Home. Its code loads
 * the first time one opens; with nothing open it renders nothing. The modal
 * dialog sits in the top layer, so a clipping tile around it never cuts it.
 */
export function EntityDialog({
  detail,
  query,
  timezone,
  onClose,
}: {
  detail: Detail | null;
  /** The filters the details are counted with. */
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
