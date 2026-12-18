import { TrackGrouping } from '../TrackGrouping';
import { ArchiveSectionShell } from './ArchiveSectionShell';
import { CatalogSummary } from './CatalogSummary';
import { ExclusionsPanel } from './ExclusionsPanel';

export function LibrarySection() {
  return (
    <ArchiveSectionShell>
      {({ data }) => (
        <section className="archive-group archive-wide" id="archive-library">
          <h2 className="sr-only">Library management</h2>
          <ExclusionsPanel />
          <TrackGrouping />
          <CatalogSummary catalog={data?.catalog} />
        </section>
      )}
    </ArchiveSectionShell>
  );
}
