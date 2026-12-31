import { memo, Suspense, useLayoutEffect, useRef, useState } from 'react';
import type { ListeningExclusion } from '../shared/exclusions';
import type { CatalogKind, EntityDetailItem } from '../shared/types';
import { lazyWithRetry } from '../lib/lazy-recovery';
import { Dialog, ErrorBoundary } from './ui';
import { useEntityDetails } from './entity-details-context';

const EntityDetails = lazyWithRetry(
  () => import('./EntityDetails'),
  'EntityDetails',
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
 * inside a portalled modal shell so the host layout never shifts.
 */
function EntityDetailsDialogImpl({
  detail,
  query,
  timezone,
  onClose,
  onOpenJourney,
  onOpenActivityDay,
  onOpenLifeChapter,
  onExcluded,
}: {
  detail: EntityDetailTarget | null;
  query: string;
  timezone: string;
  onClose: () => void;
  onOpenJourney?: (artistKey: string) => void;
  onOpenActivityDay?: (day: string) => void;
  onOpenLifeChapter?: (chapterId: string) => void;
  onExcluded?: (exclusion: ListeningExclusion) => void;
}) {
  const controller = useEntityDetails();
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  const [attemptState, setAttemptState] = useState<{
    detail: EntityDetailTarget | null;
    attempt: number;
  }>({ detail, attempt: detail ? 1 : 0 });

  let openAttempt = attemptState.attempt;
  if (attemptState.detail !== detail) {
    openAttempt = detail ? attemptState.attempt + 1 : attemptState.attempt;
    setAttemptState({ detail, attempt: openAttempt });
  }

  useLayoutEffect(() => {
    if (detail && !wasOpen.current) {
      openerRef.current =
        typeof document !== 'undefined' &&
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    } else if (!detail) {
      openerRef.current = null;
    }
    wasOpen.current = !!detail;
  }, [detail]);

  if (!detail) return null;

  const handleOpenJourney =
    onOpenJourney ??
    (controller?.openArtistJourney
      ? (artistKey: string) => {
          onClose();
          controller.openArtistJourney?.(artistKey);
        }
      : undefined);

  const handleOpenActivityDay =
    onOpenActivityDay ??
    (controller?.openActivityDay
      ? (day: string) => {
          onClose();
          controller.openActivityDay?.(day);
        }
      : undefined);

  const handleOpenLifeChapter =
    onOpenLifeChapter ??
    (controller?.openLifeChapter
      ? (chapterId: string) => {
          onClose();
          controller.openLifeChapter?.(chapterId);
        }
      : undefined);

  const handleExcluded =
    onExcluded ??
    (controller?.notifyExcluded
      ? (exclusion: ListeningExclusion) => {
          const opener = openerRef.current;
          onClose();
          controller.notifyExcluded?.(exclusion, opener);
        }
      : undefined);

  return (
    <ErrorBoundary
      tier="dialog"
      name="Listening details"
      subject="listening details"
      resetKey={`${detail.kind}:${detail.item.key}:${openAttempt}`}
      returnFocusTo={openerRef}
      onDismiss={onClose}
    >
      <Suspense
        fallback={
          <Dialog
            label="Listening details"
            className="entity-dialog details-dialog details-loading-dialog"
            closeLabel="Close details"
            closeOnBackdrop
            returnFocusTo={openerRef}
            onClose={onClose}
          >
            <p role="status" className="details-loading-status">
              Loading listening details…
            </p>
          </Dialog>
        }
      >
        <EntityDetails
          kind={detail.kind}
          item={detail.item}
          query={query}
          timezone={timezone}
          close={onClose}
          returnFocusTo={openerRef}
          onOpenJourney={handleOpenJourney}
          onOpenActivityDay={handleOpenActivityDay}
          onOpenLifeChapter={handleOpenLifeChapter}
          onExcluded={handleExcluded}
        />
      </Suspense>
    </ErrorBoundary>
  );
}

export const EntityDetailsDialog = memo(
  EntityDetailsDialogImpl,
  (prev, next) =>
    (!prev.detail && !next.detail) ||
    (prev.detail === next.detail &&
      prev.query === next.query &&
      prev.timezone === next.timezone &&
      prev.onClose === next.onClose &&
      prev.onOpenJourney === next.onOpenJourney &&
      prev.onOpenActivityDay === next.onOpenActivityDay &&
      prev.onOpenLifeChapter === next.onOpenLifeChapter &&
      prev.onExcluded === next.onExcluded),
);
