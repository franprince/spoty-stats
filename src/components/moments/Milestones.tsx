import {
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  MILESTONE_RULES as RULES,
  type Milestone,
  type Milestones as MilestonesResult,
} from '../../shared/milestones';
import { api, hours, number } from '../../api';
import { navigation } from '../../navigation';
import { QueryFeedback } from '../QueryFeedback';
import {
  Button,
  EmptyArchiveState,
  EmptySelectionState,
  ErrorBoundary,
  filtersFromQuery,
} from '../ui';
import { lazyWithRetry } from '../../lib/lazy-recovery';
import { MomentReplay } from '../motion/MomentReplay';
import { useMoment } from '../motion/useMoment';
import {
  isAllHistory,
  selectionLabel,
  selectionPhrase,
} from '../filters/selection-label';
import type { Open } from './Badge';
import { MilestoneYear } from './MilestoneYear';
import { ArchiveWidgets, ArrivalBoard, GoalCard } from './MilestoneWidgets';
import { EntityDetailsDialog } from '../EntityDetailsDialog';
import type { CloseHow } from './Unlock';
import {
  planUnlocks,
  readFresh,
  readSeen,
  writeFresh,
  writeSeen,
} from './unlock-seen';
import {
  contentLabel,
  dayName,
  historyQuery,
  measuredTime,
  type PanelDetail,
  type PanelProps,
} from './panel-query';

const load =
  (params: string) =>
  async ({ signal }: { signal: AbortSignal }) => {
    const body = await api<MilestonesResult>('/api/milestones?' + params, {
      signal,
    });
    if (
      !body ||
      !Array.isArray(body.reached) ||
      !Array.isArray(body.upcoming) ||
      (body.next !== null && !body.next?.listens)
    )
      throw new Error('Unexpected response.');
    return body;
  };
/** How far along from the previous mark to the next one; the meter clamps it. */
const fill = (from: number, threshold: number, remaining: number) =>
  (threshold - from - remaining) / (threshold - from);
// The celebration and its turntable, medal and plaque load only when one opens.
const Unlock = lazyWithRetry(() => import('./Unlock'), {
  key: 'milestones-unlock',
});

const pool = `your ${RULES.anniversaryArtists} most-recorded artists with ${RULES.anniversaryMinimumListens} or more counted listens`;
const milestonesCapabilities = navigation
  .find((item) => item.id === 'moments')!
  .sections.find((item) => item.id === 'milestones')!.view.filters;

/** The celebration open now: the visit's new milestones, or one replayed. */
type Celebration = {
  list: Milestone[];
  replay: boolean;
  /** Where focus returns when it closes. */
  opener: HTMLElement | null;
};

export function Milestones({
  query,
  filters,
  archive,
  timezone,
  archiveEmpty,
  recovery,
}: PanelProps) {
  const headingId = useId();
  const label = selectionLabel(query);
  const period = selectionPhrase(query);
  const wholeHistory = isAllHistory(query);
  const [detail, setDetail] = useState<PanelDetail | null>(null);
  const milestones = useQuery({
    queryKey: ['milestones', query],
    queryFn: load(query),
  });
  const data = milestones.data;
  const content = new URLSearchParams(query).get('content') ?? 'music';

  // New milestones since the last visit, planned once per answer under All
  // history (elsewhere the same ids count other things): a first run seeds
  // them all, later visits queue the newest few and seed the rest.
  const [plan, setPlan] = useState<{
    query: string;
    queue: Milestone[];
    seed: string[];
  } | null>(null);
  if (data && wholeHistory && plan?.query !== query) {
    const next = planUnlocks(data.reached, readSeen(content));
    setPlan({ query, ...next });
  }
  // A first run writes its key even with nothing reached yet, so the first
  // milestone ever is celebrated.
  useEffect(() => {
    if (!plan) return;
    writeSeen(content, plan.seed);
    if (plan.queue.length)
      writeFresh(
        content,
        plan.queue.map((item) => item.id),
      );
  }, [plan, content]);
  const [earlier] = useState(() => readFresh(content));
  const [closed, setClosed] = useState<string | null>(null);
  const [replayed, setReplayed] = useState<Celebration | null>(null);
  const queued =
    plan && plan.queue.length > 0 && closed !== plan.query ? plan : null;
  const celebration: Celebration | null =
    replayed ??
    (queued ? { list: queued.queue, replay: false, opener: null } : null);
  // This visit's new milestones keep a New pill on the page.
  const fresh = useMemo(
    () => new Set([...earlier, ...(plan?.queue.map((item) => item.id) ?? [])]),
    [earlier, plan],
  );

  // The page's own moment plays once per visit, and never behind a
  // celebration: after one, the page rests until it is replayed.
  const root = useRef<HTMLElement>(null);
  const [loud, setLoud] = useState(false);
  const quiet = fresh.size > 0 && !loud;
  const selectionEmpty = !archiveEmpty && !!data && data.events === 0;
  const moment = useMoment('milestones', root, {
    ready: !!data && data.events > 0 && !quiet,
  });
  const pageMoment = {
    ...moment,
    replay: () => {
      setLoud(true);
      moment.replay();
    },
  };
  const heading = useRef<HTMLHeadingElement>(null);
  const finish = (how: CloseHow, item: Milestone) => {
    const opener = celebration?.opener;
    if (!celebration?.replay)
      writeSeen(
        content,
        (celebration?.list ?? []).map((one) => one.id),
      );
    setReplayed(null);
    if (plan) setClosed(plan.query);
    // After React lets the dialog go, show the milestone or return focus.
    setTimeout(() => {
      const year = root.current?.querySelector<HTMLElement>(
        `[data-year="${item.day.slice(0, 4)}"]`,
      );
      if (how === 'show' && year) {
        year.scrollIntoView?.({ block: 'center' });
        year.querySelector<HTMLElement>('h4')?.focus();
      } else (opener?.isConnected ? opener : heading.current)?.focus();
    });
  };

  const open: Open = useCallback(
    (kind, entity) =>
      setDetail({
        kind,
        item: { key: entity.key, name: entity.name, artist: entity.artist },
        query: historyQuery(query),
      }),
    [query],
  );
  const replay = useCallback((item: Milestone, opener: HTMLElement) => {
    setReplayed({
      list: [item],
      replay: true,
      opener,
    });
  }, []);
  const reached = data?.reached ?? [];
  const reachedByYear = useMemo(
    () => byYear(data?.reached ?? []),
    [data?.reached],
  );
  const inPeriod = wholeHistory ? '' : ` within ${period}`;
  const empty = wholeHistory
    ? 'No milestones recorded yet.'
    : `No milestones reached${inPeriod}.`;
  const next = data?.next ?? null;
  const songs = reached.filter((item) => item.kind === 'song').length;
  const songsCapped = !!data && songs < data.total;
  return (
    <section
      ref={root}
      className="ui-panel moments-panel milestones"
      aria-labelledby={headingId}
      data-moment={quiet ? 'still' : moment.state}
    >
      <header className="moments-panel-head">
        <h2 className="sr-only" id={headingId} ref={heading} tabIndex={-1}>
          Milestones
        </h2>
        <span className="moments-panel-sub">
          {label} · {contentLabel(new URLSearchParams(query).get('content'))}
        </span>
        {!selectionEmpty && (
          <MomentReplay moment={pageMoment} className="ms-replay-page" />
        )}
      </header>
      {archiveEmpty && !data?.events ? (
        <EmptyArchiveState
          variant="compact"
          title="Your archive is empty"
          description="Import your Spotify listening history to track listen milestones, hours reached, and artist anniversaries."
          onImport={recovery?.onOpenData}
        />
      ) : (
        <>
          <QueryFeedback query={milestones} label="Counting your milestones…" />
          {data &&
            (data.events === 0 ? (
              <EmptySelectionState
                filters={filters ?? filtersFromQuery(query)}
                capabilities={milestonesCapabilities}
                archive={archive}
                headingLevel={3}
                recovery={recovery}
              />
            ) : (
              <>
                {/* The widgets draw these totals; this sentence reads them. */}
                <p className="sr-only">
                  {number(data.events)} counted listens{' '}
                  {wholeHistory ? 'recorded' : `in ${period}`}
                  <span>
                    {' '}
                    · {measuredTime(data.measured_ms, data.measured_events)}
                  </span>
                </p>
                <ArchiveWidgets
                  data={data}
                  wholeHistory={wholeHistory}
                  period={period}
                />
                {!wholeHistory && data.first_day && (
                  <p className="moments-panel-note">
                    Counted within {period}: totals start on{' '}
                    {dayName(data.first_day)}.
                  </p>
                )}
                {next ? (
                  <div className="ms-group">
                    <h3>Next</h3>
                    <ul className="ms-meters" aria-label="Next">
                      <GoalCard
                        kind="listens"
                        target={next.listens.threshold}
                        left={number(next.listens.remaining)}
                        share={fill(
                          next.listens.from,
                          next.listens.threshold,
                          next.listens.remaining,
                        )}
                      />
                      {next.hours && (
                        <GoalCard
                          kind="hours"
                          target={next.hours.threshold}
                          left={hours(next.hours.remaining_ms)}
                          share={fill(
                            next.hours.from * 3600000,
                            next.hours.threshold * 3600000,
                            next.hours.remaining_ms,
                          )}
                        />
                      )}
                    </ul>
                  </div>
                ) : (
                  <div className="moments-scope-bar">
                    <p className="moments-panel-note">
                      Coming up and Next count your whole history. Choose All
                      history to see them.
                    </p>
                    {!wholeHistory && recovery?.onAllHistory && (
                      <Button
                        size="large"
                        className="moments-all-history-btn"
                        onClick={recovery.onAllHistory}
                      >
                        Switch to All history
                      </Button>
                    )}
                  </div>
                )}
                {next && (
                  <div className="ms-group">
                    <h3>Coming up</h3>
                    {data.upcoming.length ? (
                      <>
                        <ArrivalBoard
                          items={data.upcoming}
                          media={data.media}
                          open={open}
                        />
                        <p className="moments-panel-note">
                          Anniversaries in the next {RULES.anniversaryDays} days
                          among {pool}.
                        </p>
                      </>
                    ) : (
                      <p className="moments-panel-note">
                        No anniversaries of a first recorded listen in the next{' '}
                        {RULES.anniversaryDays} days among {pool}.
                      </p>
                    )}
                  </div>
                )}
                <div className="ms-group">
                  <h3>Reached</h3>
                  {reached.length ? (
                    <ol className="ms-years" aria-label="Reached">
                      {reachedByYear.map(([year, items]) => (
                        <li key={year}>
                          <MilestoneYear
                            year={year}
                            items={items}
                            media={data.media}
                            open={open}
                            fresh={wholeHistory ? fresh : undefined}
                            onReplay={replay}
                          />
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p>{empty}</p>
                  )}
                  {songsCapped && (
                    <p className="moments-panel-note">
                      Showing the latest {number(songs)} of {number(data.total)}{' '}
                      song milestones.
                    </p>
                  )}
                  <p className="moments-panel-note">
                    Recorded archive only: dates can move if older history is
                    imported.
                  </p>
                </div>
              </>
            ))}
        </>
      )}
      <EntityDetailsDialog
        detail={detail}
        query={detail?.query ?? query}
        timezone={timezone}
        onClose={() => setDetail(null)}
      />
      {celebration && data && (
        <ErrorBoundary
          tier="widget"
          silent
          resetKey={celebration.list.map((item) => item.id).join()}
        >
          <Suspense fallback={null}>
            <Unlock
              key={celebration.list.map((item) => item.id).join()}
              list={celebration.list}
              replay={celebration.replay}
              reached={data.reached}
              media={data.media}
              firstDay={data.first_day}
              onShown={(id) => {
                if (!celebration.replay) writeSeen(content, [id]);
              }}
              onClose={finish}
            />
          </Suspense>
        </ErrorBoundary>
      )}
    </section>
  );
}

/** Reached milestones by calendar year, newest year first. */
const byYear = (items: Milestone[]) => {
  const years = new Map<string, Milestone[]>();
  for (const item of items) {
    const year = item.day.slice(0, 4);
    let list = years.get(year);
    if (!list) {
      list = [];
      years.set(year, list);
    }
    list.push(item);
  }
  return [...years];
};
