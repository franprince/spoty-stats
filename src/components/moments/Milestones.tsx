import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  MILESTONE_RULES as RULES,
  type Milestone,
  type Milestones as MilestonesResult,
} from '../../shared/milestones';
import { api, hours, number } from '../../api';
import { QueryFeedback } from '../QueryFeedback';
import {
  isAllHistory,
  selectionLabel,
  selectionPhrase,
} from '../filters/selection-label';
import type { Open } from './Badge';
import { MilestoneYear } from './MilestoneYear';
import { ArchiveWidgets, ArrivalBoard, GoalCard } from './MilestoneWidgets';
import { PanelDetails } from './PanelDetails';
import {
  contentLabel,
  dayName,
  historyQuery,
  measuredTime,
  ranking,
  type PanelDetail,
  type PanelProps,
} from './panel-query';

const load = (params: string) => async () => {
  const body = await api<MilestonesResult>('/api/milestones?' + params);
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
const pool = `your ${RULES.anniversaryArtists} most-recorded artists with ${RULES.anniversaryMinimumListens} or more counted listens`;

export function Milestones({ query, timezone }: PanelProps) {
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
  const open: Open = (kind, entity) =>
    setDetail({ kind, item: ranking(entity), query: historyQuery(query) });
  const reached = data?.reached ?? [];
  const inPeriod = wholeHistory ? '' : ` within ${period}`;
  const empty = !data?.events
    ? `Nothing is recorded for this content${wholeHistory ? ' yet' : inPeriod}.`
    : wholeHistory
      ? 'No milestones recorded yet.'
      : `No milestones reached${inPeriod}.`;
  const next = data?.next ?? null;
  const songs = reached.filter((item) => item.kind === 'song').length;
  const songsCapped = !!data && songs < data.total;
  return (
    <section
      className="panel moments-panel milestones"
      aria-labelledby={headingId}
      data-moment="play"
    >
      <header className="moments-panel-head">
        <h2 id={headingId}>Milestones</h2>
        <span className="moments-panel-sub">
          {label} · {contentLabel(new URLSearchParams(query).get('content'))}
        </span>
      </header>
      <QueryFeedback query={milestones} label="Counting your milestones…" />
      {data && (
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
              Counted within {period}: totals start on {dayName(data.first_day)}
              .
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
            <p className="moments-panel-note">
              Coming up and Next count your whole history. Choose All history to
              see them.
            </p>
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
                    Anniversaries in the next {RULES.anniversaryDays} days among{' '}
                    {pool}.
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
                {byYear(reached).map(([year, items]) => (
                  <li key={year}>
                    <MilestoneYear
                      year={year}
                      items={items}
                      media={data.media}
                      open={open}
                    />
                  </li>
                ))}
              </ol>
            ) : (
              <p>{empty}</p>
            )}
            {songsCapped && (
              <p className="moments-panel-note">
                Showing the latest {number(songs)} of {number(data.total)} song
                milestones.
              </p>
            )}
            <p className="moments-panel-note">
              Recorded archive only: dates can move if older history is
              imported.
            </p>
          </div>
        </>
      )}
      <PanelDetails
        detail={detail}
        timezone={timezone}
        close={() => setDetail(null)}
      />
    </section>
  );
}

/** Reached milestones by calendar year, newest year first. */
const byYear = (items: Milestone[]) => {
  const years = new Map<string, Milestone[]>();
  for (const item of items) {
    const year = item.day.slice(0, 4);
    years.set(year, [...(years.get(year) ?? []), item]);
  }
  return [...years];
};
