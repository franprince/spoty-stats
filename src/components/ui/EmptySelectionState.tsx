import { useId, useRef, type ReactNode } from 'react';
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

export interface FilterRecoveryActions {
  onAllHistory?: () => void;
  onAnchorLatest?: () => void;
  onClearMinimumMs?: () => void;
  onShowAllMusic?: () => void;
  onResetFilters?: () => void;
  onOpenData?: () => void;
}

export interface FilteredViewProps {
  query: string;
  filters?: Filters;
  archive?: RecordedSpan;
  recovery?: FilterRecoveryActions;
}

export interface ActiveFilteredViewProps extends FilteredViewProps {
  active: boolean;
}

export interface EmptySelectionStateProps {
  filters: Filters;
  capabilities?: FilterCapabilities;
  archive?: RecordedSpan;
  resolvedPeriod?: { from: string | null; to: string | null } | null;
  title?: ReactNode;
  headingLevel?: 2 | 3;
  note?: ReactNode;
  /**
   * The look of the view it replaces: `panel` is the shared centred empty
   * panel, `inset` the dashed box inside a tool (with `icon`), and `poster`
   * Home's dark record poster.
   */
  variant?: 'panel' | 'inset' | 'poster';
  /** Shown above the title of an `inset` panel. */
  icon?: ReactNode;
  className?: string;
  recovery?: FilterRecoveryActions;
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
  variant = 'panel',
  icon,
  className,
  recovery,
}: EmptySelectionStateProps) {
  const titleId = useId();
  const root = useRef<HTMLElement>(null);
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
    'all-history': recovery?.onAllHistory,
    'anchor-latest': recovery?.onAnchorLatest,
    'clear-minimum-ms': recovery?.onClearMinimumMs,
    'show-all-music': recovery?.onShowAllMusic,
    'reset-filters': recovery?.onResetFilters,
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

  // The panel goes away once a recovery works, so hand focus to the view's
  // heading before the button that held it unmounts.
  const recover = (action: () => void) => () => {
    const view = root.current?.closest('main') ?? null;
    const heading = view?.querySelector<HTMLElement>('h1');
    action();
    if (heading) {
      if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  };

  const onOpenData = recovery?.onOpenData;
  const showOpenData = !readOnly && !!onOpenData;
  const Heading = headingLevel === 3 ? 'h3' : 'h2';

  return (
    <section
      ref={root}
      aria-labelledby={titleId}
      className={cx(
        'ui-empty-selection',
        variant === 'panel' && 'ui-empty',
        variant === 'inset' && 'ui-empty is-inset',
        variant === 'poster' && 'home-empty',
        className,
      )}
    >
      {icon}
      <Heading
        id={titleId}
        className={cx(
          variant === 'panel' && 'ui-title',
          variant === 'poster' && 'home-empty-title',
        )}
      >
        {title}
      </Heading>
      <p>{diagnostics.description}</p>

      {diagnostics.summaryRows.length > 0 && (
        <ul
          className="ui-empty-selection-summary"
          aria-label="Active filter summary"
        >
          {diagnostics.summaryRows.map((row) => (
            <li key={row}>{row}</li>
          ))}
        </ul>
      )}

      {note && <div className="ui-empty-selection-note">{note}</div>}

      {(actions.length > 0 || showOpenData) && (
        <div className="ui-empty-selection-actions">
          {actions.map((action, index) => (
            <Button
              key={action.id}
              variant={index === 0 ? 'primary' : 'secondary'}
              onClick={recover(action.onClick)}
            >
              {action.label}
            </Button>
          ))}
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
