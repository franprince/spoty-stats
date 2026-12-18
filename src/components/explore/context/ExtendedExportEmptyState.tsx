import type { ReactNode } from 'react';
import { Compass } from 'lucide-react';
import type { Filters } from '../../../shared/types';
import type { RecordedSpan } from '../../filters/period-years';
import {
  EmptySelectionState,
  filtersFromQuery,
  type FilterRecoveryActions,
} from '../../ui';
import { contextCapabilities } from './capabilities';

export interface ExtendedExportEmptyStateProps {
  query: string;
  filters?: Filters;
  archive?: RecordedSpan;
  title?: ReactNode;
  note: ReactNode;
  recovery?: FilterRecoveryActions;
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
