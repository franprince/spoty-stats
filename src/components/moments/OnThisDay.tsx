import {
  type SubmitEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type { AnalyticsRevision } from '../../shared/analytics-cache';
import type { OnThisDay as OnThisDayResult } from '../../shared/on-this-day';
import { api } from '../../api';
import { navigation } from '../../navigation';
import { QueryFeedback } from '../QueryFeedback';
import {
  Button,
  EmptyArchiveState,
  EmptySelectionState,
  Field,
  Select,
  filtersFromQuery,
  usePopoverDismiss,
} from '../ui';
import { useMoment } from '../motion/useMoment';
import {
  isAllHistory,
  selectionLabel,
  selectionPhrase,
} from '../filters/selection-label';
import { EntityDetailsDialog } from '../EntityDetailsDialog';
import {
  MONTHS,
  contentLabel,
  dayIn,
  daysInMonth,
  formatMonthDay,
  historyQuery,
  monthDayName,
  shiftMonthDay,
  shortMonthDayName,
  type PanelDetail,
  type PanelProps,
} from './panel-query';
import { tapeYears } from './time-machine';
import { TimeMachine, type OpenEntry } from './TimeMachine';

const load =
  (params: string) =>
  async ({ signal }: { signal: AbortSignal }) => {
    const body = await api<OnThisDayResult>('/api/on-this-day?' + params, {
      signal,
    });
    if (!body || !Array.isArray(body.years) || typeof body.day !== 'string')
      throw new Error('Unexpected response.');
    return body;
  };

const onThisDayCapabilities = navigation
  .find((item) => item.id === 'moments')!
  .sections.find((item) => item.id === 'on-this-day')!.view.filters;

export function OnThisDay({
  query,
  filters,
  archive,
  timezone,
  archiveEmpty,
  day,
  onDayChange,
  onOpenActivityDay,
  onAllHistory,
  recovery,
  carried,
}: PanelProps & {
  /** URL-persisted month-day (`MM-DD`), or `''` for today. */
  day?: string;
  /** Updates the selected month-day (`null` for today). */
  onDayChange?: (day: string | null) => void;
  /** Opens Your data -> Activity scoped to a single local day. */
  onOpenActivityDay?: (day: string) => void;
  /** Switches to All history, keeping the shown day (null for today). */
  onAllHistory?: (day: string | null, todayDay: string | null) => void;
  /** Set when this panel opens from that switch, with the day/anchor to keep. */
  carried?: { day?: string | null; todayDay: string | null } | null;
}) {
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  // The switch button that had focus is gone with the old panel: keep focus
  // in this one, on its heading.
  const arrivedFromSwitch = useRef(!!carried);
  useEffect(() => {
    if (!arrivedFromSwitch.current) return;
    arrivedFromSwitch.current = false;
    headingRef.current?.focus();
  }, []);
  const popoverId = useId();
  const queryClient = useQueryClient();
  const label = selectionLabel(query);
  const period = selectionPhrase(query);
  const wholeHistory = isAllHistory(query);
  // A month-and-day other than today's, or null for today.
  const isControlled = day !== undefined;
  const [localPicked, setLocalPicked] = useState<string | null>(
    () => carried?.day ?? null,
  );
  const picked = isControlled ? day || null : localPicked;
  const selectDay = useCallback(
    (next: string | null) => {
      if (!isControlled) setLocalPicked(next);
      onDayChange?.(next);
    },
    [isControlled, onDayChange],
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [draftMonth, setDraftMonth] = useState(1);
  const [draftDay, setDraftDay] = useState(1);
  const [detail, setDetail] = useState<PanelDetail | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const monthSelectRef = useRef<HTMLSelectElement>(null);
  const prevOtherParamsRef = useRef<string | null>(null);
  const carriedTodayDay = carried?.todayDay ?? null;
  const subscribeRevision = useCallback(
    (onStoreChange: () => void) =>
      queryClient.getQueryCache().subscribe((event) => {
        if (
          event.query.queryKey[0] === 'analytics-revision' &&
          event.query.queryKey[1] === timezone
        )
          onStoreChange();
      }),
    [queryClient, timezone],
  );
  const getRevisionDay = useCallback(
    () =>
      queryClient.getQueryData<AnalyticsRevision>([
        'analytics-revision',
        timezone,
      ])?.day || undefined,
    [queryClient, timezone],
  );
  const revisionDay = useSyncExternalStore(
    subscribeRevision,
    getRevisionDay,
    getRevisionDay,
  );
  const getRevisionPending = useCallback(() => {
    const entry = queryClient.getQueryCache().find<AnalyticsRevision>({
      queryKey: ['analytics-revision', timezone],
      exact: true,
    });
    if (
      !entry ||
      entry.state.data?.day ||
      entry.state.status !== 'pending' ||
      entry.state.errorUpdateCount > 0 ||
      entry.state.fetchFailureCount > 0
    )
      return false;
    if (entry.state.fetchStatus === 'fetching') return true;
    if (entry.getObserversCount() > 0) return entry.isActive();
    // On the initial render of a deep link or timezone switch, a parent
    // useAnalyticsFreshness hook has built the cache entry before its observer
    // subscribes; wait only if the entry is enabled to fetch.
    const enabled = (entry.options as { enabled?: unknown }).enabled;
    return enabled !== false && typeof entry.options.queryFn === 'function';
  }, [queryClient, timezone]);
  const revisionPending = useSyncExternalStore(
    subscribeRevision,
    getRevisionPending,
    getRevisionPending,
  );
  const anchorDay = revisionDay ?? carriedTodayDay;
  const waitingForRevision = !!picked && !anchorDay && revisionPending;
  const needsToday =
    !picked ||
    (!anchorDay && !waitingForRevision) ||
    (!!anchorDay && picked === anchorDay.slice(5));
  const today = useQuery({
    queryKey: ['on-this-day', query],
    queryFn: load(query),
    enabled: needsToday,
  });
  const todayDay = needsToday
    ? (today.data?.day ?? revisionDay ?? carriedTodayDay)
    : (revisionDay ?? carriedTodayDay);
  useEffect(() => {
    if (isControlled && picked && todayDay && picked === todayDay.slice(5)) {
      onDayChange?.(null);
    }
  }, [isControlled, onDayChange, picked, todayDay]);
  const monthDay =
    picked && todayDay && picked !== todayDay.slice(5) ? picked : null;
  const params =
    monthDay && todayDay
      ? `${query}&day=${dayIn(Number(todayDay.slice(0, 4)), monthDay)}`
      : null;
  useEffect(() => {
    const previous = prevOtherParamsRef.current;
    if (previous && previous !== params) {
      void queryClient.cancelQueries({
        queryKey: ['on-this-day', previous],
        exact: true,
      });
    }
    prevOtherParamsRef.current = params;
  }, [params, queryClient]);
  useEffect(
    () => () => {
      const active = prevOtherParamsRef.current;
      if (active) {
        void queryClient.cancelQueries({
          queryKey: ['on-this-day', active],
          exact: true,
        });
      }
    },
    [queryClient],
  );
  const other = useQuery({
    queryKey: ['on-this-day', params],
    queryFn: load(params ?? query),
    enabled: !!params,
  });
  const shown = monthDay || waitingForRevision ? other : today;
  const data = shown.data;
  const current = monthDay ?? todayDay?.slice(5);
  const step = (amount: number) => {
    if (!current) return;
    const next = shiftMonthDay(current, amount);
    selectDay(todayDay && next === todayDay.slice(5) ? null : next);
  };
  const closePicker = (returnFocus: boolean) => {
    setPickerOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  };
  const openPicker = () => {
    if (!current) return;
    const [m, d] = current.split('-').map(Number);
    setDraftMonth(m);
    setDraftDay(d);
    setPickerOpen(true);
  };
  useEffect(() => {
    if (!pickerOpen) return;
    monthSelectRef.current?.focus();
  }, [pickerOpen]);
  usePopoverDismiss(pickerOpen, popoverRef, triggerRef, () =>
    setPickerOpen(false),
  );
  const pickMonthDay = (next: string) => {
    selectDay(todayDay && next === todayDay.slice(5) ? null : next);
  };
  // The empty-state jump button unmounts once another date is chosen: move
  // focus to the panel heading so keyboard focus stays in this section.
  const jumpToNearest = (next: string) => {
    pickMonthDay(next);
    headingRef.current?.focus();
  };
  const jumpToDate = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    pickMonthDay(formatMonthDay(draftMonth, draftDay));
    closePicker(true);
  };
  const maxDay = daysInMonth(draftMonth);
  const open: OpenEntry = (kind, item, day) =>
    setDetail({
      kind,
      item: { key: item.key, name: item.name, artist: item.artist },
      query: historyQuery(query, day),
    });
  const tapes = data ? tapeYears(data, wholeHistory) : [];
  // The page's moment: the deck rewinds from today, and the tapes slide in.
  const root = useRef<HTMLElement>(null);
  const moment = useMoment('on-this-day', root, { ready: tapes.length > 0 });
  return (
    <section
      ref={root}
      className="ui-panel moments-panel on-this-day"
      aria-labelledby={headingId}
      data-moment={moment.state}
    >
      <header className="moments-panel-head">
        <h2 className="sr-only" id={headingId} ref={headingRef} tabIndex={-1}>
          On this day
        </h2>
        <p className="moments-panel-sub">
          {current && (
            <>
              <strong>{monthDayName(current)}</strong>
              {!monthDay && ' · today'} ·{' '}
            </>
          )}
          {label} · {contentLabel(new URLSearchParams(query).get('content'))}
        </p>
        <div
          className="moments-panel-steps"
          role="group"
          aria-label="Choose a day"
        >
          <button
            type="button"
            className="moments-step moments-step-icon"
            aria-label="Previous day"
            disabled={!current}
            onClick={() => step(-1)}
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <div className="moments-date-picker">
            <button
              ref={triggerRef}
              type="button"
              className="moments-step moments-date-trigger"
              disabled={!current}
              aria-haspopup="dialog"
              aria-expanded={pickerOpen}
              aria-controls={popoverId}
              aria-label={
                current
                  ? `Choose date, ${monthDayName(current)}`
                  : 'Choose date'
              }
              onClick={() => (pickerOpen ? closePicker(false) : openPicker())}
            >
              <CalendarDays size={16} aria-hidden="true" />
              <span>{current ? shortMonthDayName(current) : 'Date'}</span>
              <ChevronDown size={14} aria-hidden="true" />
            </button>
            {pickerOpen && (
              <div
                ref={popoverRef}
                id={popoverId}
                role="dialog"
                aria-label="Jump to date"
                className="moments-date-popover"
              >
                <form className="moments-date-form" onSubmit={jumpToDate}>
                  <div className="moments-date-fields">
                    <Field label="Month" className="moments-date-field">
                      <Select
                        ref={monthSelectRef}
                        value={draftMonth}
                        onChange={(event) => {
                          const nextMonth = Number(event.target.value);
                          setDraftMonth(nextMonth);
                          setDraftDay((d) =>
                            Math.min(d, daysInMonth(nextMonth)),
                          );
                        }}
                      >
                        {MONTHS.map((name, index) => (
                          <option key={name} value={index + 1}>
                            {name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Day" className="moments-date-field">
                      <Select
                        value={draftDay}
                        onChange={(event) =>
                          setDraftDay(Number(event.target.value))
                        }
                      >
                        {Array.from({ length: maxDay }, (_, index) => (
                          <option key={index + 1} value={index + 1}>
                            {index + 1}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                  <p className="moments-date-note">
                    Includes Feb 29 in leap years
                  </p>
                  <Button
                    type="submit"
                    variant="primary"
                    size="large"
                    className="moments-date-submit"
                  >
                    Jump to date
                  </Button>
                </form>
              </div>
            )}
          </div>
          <button
            type="button"
            className="moments-step"
            disabled={!monthDay}
            onClick={() => selectDay(null)}
          >
            Today
          </button>
          <button
            type="button"
            className="moments-step moments-step-icon"
            aria-label="Next day"
            disabled={!current}
            onClick={() => step(1)}
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      </header>
      {archiveEmpty && !tapes.length ? (
        <EmptyArchiveState
          variant="compact"
          title="Your archive is empty"
          description="Import your Spotify listening history to revisit what you played on this date in earlier years."
          onImport={recovery?.onOpenData}
        />
      ) : (
        <>
          <QueryFeedback query={shown} label="Looking up this date…" />
          {data &&
            !tapes.length &&
            (data.first_day === null ? (
              <EmptySelectionState
                filters={filters ?? filtersFromQuery(query)}
                capabilities={onThisDayCapabilities}
                archive={archive}
                headingLevel={3}
                recovery={{
                  ...recovery,
                  onAllHistory: onAllHistory
                    ? () => onAllHistory(monthDay, todayDay)
                    : undefined,
                }}
              />
            ) : (
              <Empty
                data={data}
                period={wholeHistory ? null : period}
                onJump={jumpToNearest}
                onAllHistory={
                  wholeHistory || !onAllHistory
                    ? undefined
                    : () => onAllHistory(monthDay, todayDay)
                }
              />
            ))}
        </>
      )}
      {data && tapes.length > 0 && (
        <>
          {!wholeHistory && onAllHistory && (
            <div className="moments-scope-bar">
              <p className="moments-panel-note">
                Scoped to {period}. Switch to All history to see every earlier
                year.
              </p>
              <Button
                size="large"
                className="moments-all-history-btn"
                onClick={() => onAllHistory(monthDay, todayDay)}
              >
                Switch to All history
              </Button>
            </div>
          )}
          <TimeMachine
            key={data.day}
            data={data}
            tapes={tapes}
            wholeHistory={wholeHistory}
            period={period}
            thisYear={Number((todayDay ?? data.day).slice(0, 4))}
            playing={moment.state === 'play'}
            rewind={moment.canReplay ? moment.replay : undefined}
            open={open}
            onOpenActivityDay={onOpenActivityDay}
          />
        </>
      )}
      <EntityDetailsDialog
        detail={detail}
        query={detail?.query ?? query}
        timezone={timezone}
        onClose={() => setDetail(null)}
      />
    </section>
  );
}

/** `period` is the selection as a mid-sentence phrase, or null for All history. */
function Empty({
  data,
  period,
  onJump,
  onAllHistory,
}: {
  data: OnThisDayResult;
  period: string | null;
  onJump: (monthDay: string) => void;
  onAllHistory?: () => void;
}) {
  const year = Number(data.day.slice(0, 4));
  const first = data.first_day ? Number(data.first_day.slice(0, 4)) : null;
  const previous = data.nearest?.previous ?? null;
  const next = data.nearest?.next ?? null;
  const singleNearest = previous && next && previous === next ? previous : null;
  const hasScopeAction = Boolean(period && onAllHistory);
  const hasActions = hasScopeAction || Boolean(previous || next);
  const note = (
    <p className="moments-panel-note">
      {data.day.endsWith('02-29')
        ? '29 February only occurs in leap years. '
        : ''}
      A date without records isn’t proof that nothing was played.
    </p>
  );
  return (
    <div className="moments-panel-empty">
      <div className={hasActions ? 'moments-scope-bar' : undefined}>
        <div className="moments-empty-copy">
          {first === null ? (
            <p>
              {period
                ? `Nothing is recorded for this content within ${period}.`
                : 'Nothing is recorded for this content yet.'}
            </p>
          ) : first >= year ? (
            <p>
              {period
                ? `Within ${period} there are no earlier years to look back on.`
                : `Your recorded history starts in ${first}, so there are no earlier years to look back on yet.`}
            </p>
          ) : (
            <>
              <p>
                {period
                  ? `No records on ${monthDayName(data.day.slice(5))} within ${period}.`
                  : 'No records on this date in earlier years.'}
              </p>
              {note}
            </>
          )}
        </div>
        {hasActions && (
          <div className="moments-empty-actions">
            {singleNearest ? (
              <Button
                size="large"
                className="moments-all-history-btn"
                onClick={() => onJump(singleNearest)}
              >
                <CalendarDays size={14} aria-hidden="true" />
                <span>Jump to {shortMonthDayName(singleNearest)}</span>
              </Button>
            ) : (
              <>
                {previous && (
                  <Button
                    size="large"
                    className="moments-all-history-btn"
                    onClick={() => onJump(previous)}
                  >
                    <ChevronLeft size={14} aria-hidden="true" />
                    <span>Previous · {shortMonthDayName(previous)}</span>
                  </Button>
                )}
                {next && (
                  <Button
                    size="large"
                    className="moments-all-history-btn"
                    onClick={() => onJump(next)}
                  >
                    <span>Next · {shortMonthDayName(next)}</span>
                    <ChevronRight size={14} aria-hidden="true" />
                  </Button>
                )}
              </>
            )}
            {hasScopeAction && (
              <Button
                size="large"
                className="moments-all-history-btn"
                onClick={onAllHistory}
              >
                Switch to All history
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
