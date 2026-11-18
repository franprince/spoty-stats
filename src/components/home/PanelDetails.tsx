import { lazy, Suspense } from 'react';
import type { PanelDetail } from './panel-query';

const EntityDetails = lazy(() =>
  import('../EntityDetails').then((module) => ({
    default: module.EntityDetails,
  })),
);

export function PanelDetails({
  detail,
  timezone,
  close,
}: {
  detail: PanelDetail | null;
  timezone: string;
  close: () => void;
}) {
  if (!detail) return null;
  return (
    <Suspense fallback={<p role="status">Loading listening details…</p>}>
      <EntityDetails
        kind={detail.kind}
        item={detail.item}
        query={detail.query}
        timezone={timezone}
        close={close}
      />
    </Suspense>
  );
}
