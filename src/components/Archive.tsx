import { Suspense } from 'react';
import {
  AccessSection,
  ConnectionsSection,
  ImportSection,
  LibrarySection,
} from './archive/sections';

export function Archive({
  section,
  query = '',
}: {
  section: 'import' | 'library' | 'connections' | 'access';
  /** The app's filters, for the import summary's milestones. */
  query?: string;
}) {
  return (
    <Suspense fallback={null}>
      {section === 'import' && <ImportSection query={query} />}
      {section === 'library' && <LibrarySection />}
      {section === 'connections' && <ConnectionsSection />}
      {section === 'access' && <AccessSection />}
    </Suspense>
  );
}
