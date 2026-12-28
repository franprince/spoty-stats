import type { ReactNode } from 'react';
import { InlineError, Panel } from '../ui';
import type { ArchiveData } from './types';
import { useArchive } from './useArchive';
import './archive.css';

export type ArchiveState = ReturnType<typeof useArchive>;
export type ReadyArchiveState = Omit<ArchiveState, 'data'> & {
  data: ArchiveData;
};

export function ArchiveSectionShell({
  children,
}: {
  children: (archive: ReadyArchiveState) => ReactNode;
}) {
  const archive = useArchive();
  const { data } = archive;
  return (
    <div className="archive-layout">
      {archive.isPending && (
        <Panel className="archive-wide" role="status">
          <p className="ui-muted">Loading archive details…</p>
        </Panel>
      )}
      {/* Only a failed first load: a failed background refetch keeps the
          data it already has on screen without a banner. */}
      {archive.queryError && !data && (
        <InlineError
          className="archive-wide"
          title="Couldn't load archive details."
          message={archive.queryError.message}
          onRetry={() => void archive.refetch()}
          retryDisabled={archive.isFetching}
        />
      )}
      {data && children({ ...archive, data })}
    </div>
  );
}
