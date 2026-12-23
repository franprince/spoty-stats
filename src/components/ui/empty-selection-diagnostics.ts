import { allFilters, type FilterCapabilities } from '../../navigation';
import { rollingRanges, type Filters } from '../../shared/types';
import type { RecordedSpan } from '../filters/period-years';

export type EmptySelectionRecoveryActionId =
  | 'all-history'
  | 'anchor-latest'
  | 'clear-minimum-ms'
  | 'show-all-music'
  | 'reset-filters';

export const EMPTY_SELECTION_ACTION_LABELS: Record<
  EmptySelectionRecoveryActionId,
  string
> = {
  'all-history': 'Switch to All history',
  'anchor-latest': 'End on latest recorded day',
  'clear-minimum-ms': 'Show every event',
  'show-all-music': 'Show all music',
  'reset-filters': 'Reset filters',
};

export interface EmptySelectionDiagnosticsInput {
  filters: Filters;
  capabilities?: FilterCapabilities;
  archive?: RecordedSpan;
  resolvedPeriod?: { from: string | null; to: string | null } | null;
}

export interface EmptySelectionDiagnostics {
  periodNarrowed: boolean;
  anchorToday: boolean;
  contentNarrowed: boolean;
  countNarrowed: boolean;
  outsideArchive: boolean;
  description: string;
  summaryRows: string[];
  recommendedActions: EmptySelectionRecoveryActionId[];
}

const VALID_RANGES = new Set<Filters['range']>([
  'all',
  '12m',
  '6m',
  '28d',
  'custom',
]);
const VALID_CONTENTS = new Set<Filters['content']>([
  'music',
  'podcast',
  'audiobook',
  'all',
  'unknown',
]);

const ROLLING_LABELS: Record<(typeof rollingRanges)[number], string> = {
  '12m': 'Last 12 months',
  '6m': 'Last 6 months',
  '28d': 'Last 28 days',
};

const CONTENT_LABELS: Record<Filters['content'], string> = {
  music: 'Music',
  podcast: 'Podcasts',
  audiobook: 'Audiobooks',
  all: 'All content',
  unknown: 'Unidentified',
};

const validDay = (day: unknown): day is string =>
  typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day);

const isRollingRange = (
  range: Filters['range'],
): range is (typeof rollingRanges)[number] =>
  (rollingRanges as readonly string[]).includes(range);

/** Parses a filter query string into a Filters object with safe defaults. */
export function filtersFromQuery(query: string): Filters {
  const params = new URLSearchParams(query);
  const rawRange = params.get('range') as Filters['range'] | null;
  const rawContent = params.get('content') as Filters['content'] | null;
  const rawMin = Number(params.get('minimum_ms') ?? 0);
  return {
    timezone: params.get('timezone') || 'UTC',
    range: rawRange && VALID_RANGES.has(rawRange) ? rawRange : 'all',
    anchor: params.get('anchor') === 'today' ? 'today' : 'latest',
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
    content:
      rawContent && VALID_CONTENTS.has(rawContent) ? rawContent : 'music',
    minimum_ms: Number.isFinite(rawMin) && rawMin > 0 ? rawMin : 0,
  };
}

function formatCountLabel(minimumMs: number): string {
  if (minimumMs <= 0) return 'Every event';
  if (minimumMs === 30000) return 'Measured listens ≥30s';
  const seconds = Math.round(minimumMs / 1000);
  return `Measured listens ≥${seconds}s`;
}

const dayFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

/** Two local days as one readable span: "Nov 20 – Dec 17, 2026". */
export function formatDaySpan(from: string, to: string): string {
  const start = new Date(from + 'T00:00:00Z');
  const end = new Date(to + 'T00:00:00Z');
  // ICU pads the dash with thin spaces in some versions; keep one spelling.
  return from <= to
    ? dayFormat.formatRange(start, end).replace(/\s+–\s+/u, ' – ')
    : `${dayFormat.format(start)} – ${dayFormat.format(end)}`;
}

function formatSelectedPeriod(
  filters: Filters,
  resolvedPeriod?: { from: string | null; to: string | null } | null,
): string {
  const resolved =
    validDay(resolvedPeriod?.from) && validDay(resolvedPeriod?.to)
      ? formatDaySpan(resolvedPeriod.from, resolvedPeriod.to)
      : null;
  if (filters.range === 'custom') {
    if (validDay(filters.from) && validDay(filters.to))
      return formatDaySpan(filters.from, filters.to);
    return resolved ?? 'Custom dates';
  }
  if (isRollingRange(filters.range)) {
    const label = ROLLING_LABELS[filters.range];
    const anchor =
      filters.anchor === 'today'
        ? 'ending today'
        : 'ending on your latest recorded day';
    return resolved ? `${label} ${anchor} · ${resolved}` : `${label} ${anchor}`;
  }
  return 'All history';
}

/**
 * Inspects only the filter dimensions enabled for the current view and
 * produces concise diagnostic summary lines and ordered recovery actions.
 */
export function diagnoseEmptySelection({
  filters,
  capabilities = allFilters,
  archive,
  resolvedPeriod,
}: EmptySelectionDiagnosticsInput): EmptySelectionDiagnostics {
  const rolling = isRollingRange(filters.range);
  const periodNarrowed = capabilities.period && filters.range !== 'all';
  const anchorToday =
    capabilities.period && rolling && filters.anchor === 'today';
  const contentNarrowed = capabilities.content && filters.content !== 'music';
  const countNarrowed = capabilities.count && filters.minimum_ms > 0;

  const archiveSpan =
    validDay(archive?.first_day) && validDay(archive?.last_day)
      ? { first: archive.first_day, last: archive.last_day }
      : null;

  let outsideArchive = false;
  if (capabilities.period && archiveSpan) {
    if (
      filters.range === 'custom' &&
      validDay(filters.from) &&
      validDay(filters.to)
    ) {
      outsideArchive =
        filters.to < archiveSpan.first || filters.from > archiveSpan.last;
    } else if (validDay(resolvedPeriod?.from) && validDay(resolvedPeriod?.to)) {
      outsideArchive =
        resolvedPeriod.to < archiveSpan.first ||
        resolvedPeriod.from > archiveSpan.last;
    }
  }

  const summaryRows: string[] = [];
  if (capabilities.period) {
    summaryRows.push(
      `Selected period: ${formatSelectedPeriod(filters, resolvedPeriod)}`,
    );
    if (archiveSpan)
      summaryRows.push(
        `Recorded history: ${formatDaySpan(archiveSpan.first, archiveSpan.last)}`,
      );
  }

  const secondaryParts: string[] = [];
  if (capabilities.content) {
    secondaryParts.push(`Content: ${CONTENT_LABELS[filters.content]}`);
  }
  if (capabilities.count) {
    secondaryParts.push(`Count: ${formatCountLabel(filters.minimum_ms)}`);
  }
  if (secondaryParts.length > 0) {
    summaryRows.push(secondaryParts.join(' · '));
  }

  const narrowedCount = [periodNarrowed, contentNarrowed, countNarrowed].filter(
    Boolean,
  ).length;

  let description: string;
  if (outsideArchive) {
    description =
      'Your active filters fall outside your recorded listening history.';
  } else if (anchorToday) {
    description =
      'Your rolling window ends today, which falls after your latest recorded listening.';
  } else if (narrowedCount > 1) {
    description =
      'Your active filters narrow this selection to zero matching listening events.';
  } else if (countNarrowed) {
    description =
      'The active Count filter excludes events shorter than 30 seconds or without measured listening time.';
  } else if (contentNarrowed) {
    description = 'No recorded events match the active Content filter.';
  } else if (periodNarrowed) {
    description = 'No recorded listening falls within the selected period.';
  } else {
    description = 'No recorded listening events match the current selection.';
  }

  const recommendedActions: EmptySelectionRecoveryActionId[] = [];
  if (periodNarrowed) recommendedActions.push('all-history');
  if (anchorToday) recommendedActions.push('anchor-latest');
  if (countNarrowed) recommendedActions.push('clear-minimum-ms');

  if (contentNarrowed && !periodNarrowed && !countNarrowed && !anchorToday) {
    recommendedActions.push('show-all-music');
  } else if (
    periodNarrowed ||
    anchorToday ||
    contentNarrowed ||
    (countNarrowed && narrowedCount > 1)
  ) {
    recommendedActions.push('reset-filters');
  }

  return {
    periodNarrowed,
    anchorToday,
    contentNarrowed,
    countNarrowed,
    outsideArchive,
    description,
    summaryRows,
    recommendedActions,
  };
}

/** True when any enabled filter dimension narrows the selection from default. */
export function hasNarrowedFilters(
  diagnostics: Pick<
    EmptySelectionDiagnostics,
    'periodNarrowed' | 'anchorToday' | 'contentNarrowed' | 'countNarrowed'
  >,
): boolean {
  return (
    diagnostics.periodNarrowed ||
    diagnostics.anchorToday ||
    diagnostics.contentNarrowed ||
    diagnostics.countNarrowed
  );
}
