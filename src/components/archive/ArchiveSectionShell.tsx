import type { ReactNode } from 'react';
import { InlineError } from '../ui';
import { useArchive } from './useArchive';
import './archive.css';

export type ArchiveState = ReturnType<typeof useArchive>;

export function ArchiveSectionShell({
  children,
}: {
  children: (archive: ArchiveState) => ReactNode;
}) {
  const archive = useArchive();
  return (
    <div className="archive-layout">
      {archive.isPending && <p role="status">Loading archive details…</p>}
      {/* Only a failed first load: a failed background refetch keeps the
          data it already has on screen without a banner. */}
      {archive.queryError && !archive.data && (
        <InlineError
          className="archive-wide"
          title="Couldn't load archive details."
          message={archive.queryError.message}
          onRetry={() => void archive.refetch()}
          retryDisabled={archive.isFetching}
        />
      )}
      {children(archive)}
    </div>
  );
}
