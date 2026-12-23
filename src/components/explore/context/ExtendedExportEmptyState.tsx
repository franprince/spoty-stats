import type { ReactNode } from 'react';
import { Compass } from 'lucide-react';
import {
  EmptySelectionState,
  filtersFromQuery,
  type FilteredViewProps,
} from '../../ui';
import { contextCapabilities } from './capabilities';

export interface ExtendedExportEmptyStateProps extends FilteredViewProps {
  title?: ReactNode;
  note: ReactNode;
}

export function ExtendedExportEmptyState({
  query,
  filters,
  archive,
  title = 'No extended-export events in this selection',
  note,
  recovery,
}: ExtendedExportEmptyStateProps) {
  return (
    <EmptySelectionState
      variant="inset"
      icon={<Compass size={30} aria-hidden="true" />}
      headingLevel={3}
      title={title}
      filters={filters ?? filtersFromQuery(query)}
      capabilities={contextCapabilities}
      archive={archive}
      note={note}
      recovery={recovery}
    />
  );
}
