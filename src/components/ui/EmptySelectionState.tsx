import { useId, type ReactNode } from 'react';
import { allFilters, type FilterCapabilities } from '../../navigation';
import { useReadOnly } from '../../read-only';
import type { Filters } from '../../shared/types';
import type { RecordedSpan } from '../filters/period-years';
import { Button } from './Button';
import { cx } from './classes';
import {
  diagnoseEmptySelection,
  type EmptySelectionRecoveryActionId,
} from './empty-selection-diagnostics';

export interface EmptySelectionStateProps {
  filters: Filters;
  capabilities?: FilterCapabilities;
  archive?: RecordedSpan;
  resolvedPeriod?: { from: string | null; to: string | null } | null;
  title?: ReactNode;
  headingLevel?: 2 | 3;
  note?: ReactNode;
  embedded?: boolean;
  className?: string;
  onAllHistory?: () => void;
  onAnchorLatest?: () => void;
  onClearMinimumMs?: () => void;
  onShowAllMusic?: () => void;
  onResetFilters?: () => void;
  onOpenData?: () => void;
}

const ACTION_LABELS: Record<EmptySelectionRecoveryActionId, string> = {
  'all-history': 'Switch to All history',
  'anchor-latest': 'End on latest recorded day',
  'clear-minimum-ms': 'Show every event',
  'show-all-music': 'Show all music',
  'reset-filters': 'Reset filters',
};

/**
 * Shared empty-selection panel for populated archives: diagnoses which enabled
 * filters narrow the slice to zero events and offers one-click in-context
 * recovery actions alongside a secondary Open your data link.
 */
export function EmptySelectionState({
  filters,
  capabilities = allFilters,
  archive,
  resolvedPeriod,
  title = 'No listening events in this selection',
  headingLevel = 2,
  note,
  embedded = false,
  className,
  onAllHistory,
  onAnchorLatest,
  onClearMinimumMs,
  onShowAllMusic,
  onResetFilters,
  onOpenData,
}: EmptySelectionStateProps) {
  const titleId = useId();
  const readOnly = !!useReadOnly();
  const diagnostics = diagnoseEmptySelection({
    filters,
    capabilities,
    archive,
    resolvedPeriod,
  });

  const handlers: Record<
    EmptySelectionRecoveryActionId,
    (() => void) | undefined
  > = {
    'all-history': onAllHistory,
    'anchor-latest': onAnchorLatest,
    'clear-minimum-ms': onClearMinimumMs,
    'show-all-music': onShowAllMusic ?? onResetFilters,
    'reset-filters': onResetFilters,
  };

  const actions = diagnostics.recommendedActions
    .map((id) => ({
      id,
      label: ACTION_LABELS[id],
      onClick: handlers[id],
    }))
    .filter(
      (
        item,
      ): item is {
        id: EmptySelectionRecoveryActionId;
        label: string;
        onClick: () => void;
      } => Boolean(item.onClick),
    );

  const showOpenData = !readOnly && !!onOpenData;
  const Heading = headingLevel === 3 ? 'h3' : 'h2';

  return (
    <section
      aria-labelledby={titleId}
      className={cx('ui-empty-selection', embedded && 'is-embedded', className)}
    >
      <div className="ui-empty-selection-header">
        <Heading id={titleId} className="ui-empty-selection-title">
          {title}
        </Heading>
        <p className="ui-empty-selection-lead">{diagnostics.description}</p>
      </div>

      {diagnostics.summaryRows.length > 0 && (
        <ul
          className="ui-empty-selection-summary"
          aria-label="Active filter summary"
        >
          {diagnostics.summaryRows.map((row) => (
            <li key={row} className="ui-empty-selection-row">
              {row}
            </li>
          ))}
        </ul>
      )}

      {note && <div className="ui-empty-selection-note">{note}</div>}

      {(actions.length > 0 || showOpenData) && (
        <div className="ui-empty-selection-actions">
          {actions.length > 0 && (
            <div className="ui-empty-selection-recovery">
              {actions.map((action, index) => (
                <Button
                  key={action.id}
                  variant={index === 0 ? 'primary' : 'secondary'}
                  onClick={action.onClick}
                >
                  {action.label}
                </Button>
              ))}
            </div>
          )}
          {showOpenData && (
            <Button variant="link" onClick={onOpenData}>
              Open your data
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
