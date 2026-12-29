import { TrackGrouping } from '../TrackGrouping';
import { ArchiveSectionShell } from './ArchiveSectionShell';
import { CatalogSummary } from './CatalogSummary';
import { ExclusionsPanel } from './ExclusionsPanel';

export function LibrarySection() {
  return (
    <div className="archive-layout">
      <section className="archive-group archive-wide" id="archive-library">
        <h2 className="sr-only">Library management</h2>
        <ExclusionsPanel />
        <TrackGrouping />
        <ArchiveSectionShell>
          {({ data }) => <CatalogSummary catalog={data.catalog} />}
        </ArchiveSectionShell>
      </section>
    </div>
  );
}
