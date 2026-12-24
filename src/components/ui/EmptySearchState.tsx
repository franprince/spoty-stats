import { useId, useRef, type ReactNode } from 'react';
import { allFilters, type FilterCapabilities } from '../../navigation';
import type { Filters } from '../../shared/types';
import type { RecordedSpan } from '../filters/period-years';
import { Button } from './Button';
import { cx } from './classes';
import { recoverWithHeadingFocus } from './empty-recovery';
import type { FilterRecoveryActions } from './EmptySelectionState';
import {
  EMPTY_SELECTION_ACTION_LABELS,
  diagnoseEmptySelection,
  hasNarrowedFilters,
  type EmptySelectionRecoveryActionId,
} from './empty-selection-diagnostics';

export interface EmptySearchStateProps {
  filters: Filters;
  capabilities?: FilterCapabilities;
  archive?: RecordedSpan;
  resolvedPeriod?: { from: string | null; to: string | null } | null;
  title: ReactNode;
  headingLevel?: 2 | 3;
  variant?: 'panel' | 'inset';
  icon?: ReactNode;
  className?: string;
  narrowedDescription: ReactNode;
  defaultDescription: ReactNode;
  onClearSearch: () => void;
  recovery?: FilterRecoveryActions;
}

/**
 * Shared empty-search panel for searchable views: offers Clear search as the
 * primary recovery action and adds capability-aware secondary filter recovery
 * buttons when active filters also narrow the view.
 */
export function EmptySearchState({
  filters,
  capabilities = allFilters,
  archive,
  resolvedPeriod,
  title,
  headingLevel = 2,
  variant = 'panel',
  icon,
  className,
  narrowedDescription,
  defaultDescription,
  onClearSearch,
  recovery,
}: EmptySearchStateProps) {
  const titleId = useId();
  const root = useRef<HTMLElement>(null);
  const diagnostics = diagnoseEmptySelection({
    filters,
    capabilities,
    archive,
    resolvedPeriod,
  });
  const narrowed = hasNarrowedFilters(diagnostics);

  const secondaryActions: Array<{
    id: EmptySelectionRecoveryActionId;
    label: string;
    onClick: () => void;
  }> = [];

  if (capabilities.period) {
    if (diagnostics.periodNarrowed && recovery?.onAllHistory) {
      secondaryActions.push({
        id: 'all-history',
        label: EMPTY_SELECTION_ACTION_LABELS['all-history'],
        onClick: recovery.onAllHistory,
      });
    }
    if (narrowed && recovery?.onResetFilters) {
      secondaryActions.push({
        id: 'reset-filters',
        label: EMPTY_SELECTION_ACTION_LABELS['reset-filters'],
        onClick: recovery.onResetFilters,
      });
    }
  } else if (diagnostics.contentNarrowed && !diagnostics.countNarrowed) {
    if (recovery?.onShowAllMusic) {
      secondaryActions.push({
        id: 'show-all-music',
        label: EMPTY_SELECTION_ACTION_LABELS['show-all-music'],
        onClick: recovery.onShowAllMusic,
      });
    } else if (recovery?.onResetFilters) {
      secondaryActions.push({
        id: 'reset-filters',
        label: EMPTY_SELECTION_ACTION_LABELS['reset-filters'],
        onClick: recovery.onResetFilters,
      });
    }
  } else if (narrowed && recovery?.onResetFilters) {
    secondaryActions.push({
      id: 'reset-filters',
      label: EMPTY_SELECTION_ACTION_LABELS['reset-filters'],
      onClick: recovery.onResetFilters,
    });
  }

  const recover = (action: () => void) => () =>
    recoverWithHeadingFocus(root.current, action);

  const Heading = headingLevel === 3 ? 'h3' : 'h2';

  return (
    <section
      ref={root}
      aria-labelledby={titleId}
      className={cx(
        'ui-empty-selection',
        variant === 'panel' && 'ui-empty',
        variant === 'inset' && 'ui-empty is-inset',
        className,
      )}
    >
      {icon}
      <Heading id={titleId} className={cx(headingLevel === 2 && 'ui-title')}>
        {title}
      </Heading>
      <p>{narrowed ? narrowedDescription : defaultDescription}</p>
      <div className="ui-empty-selection-actions">
        <Button variant="primary" onClick={recover(onClearSearch)}>
          Clear search
        </Button>
        {secondaryActions.map((action) => (
          <Button
            key={action.id}
            variant="secondary"
            onClick={recover(action.onClick)}
          >
            {action.label}
          </Button>
        ))}
      </div>
    </section>
  );
}
