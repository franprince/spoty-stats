import { useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { OnThisDay as OnThisDayResult } from '../../shared/on-this-day';
import { api } from '../../api';
import { QueryFeedback } from '../QueryFeedback';
import { EmptyArchiveState } from '../ui';
import { useMoment } from '../motion/useMoment';
import {
  isAllHistory,
  selectionLabel,
  selectionPhrase,
} from '../filters/selection-label';
import { EntityDetailsDialog } from '../EntityDetailsDialog';
import {
  contentLabel,
  dayIn,
  historyQuery,
  monthDayName,
  shiftMonthDay,
  type PanelDetail,
  type PanelProps,
} from './panel-query';
import { tapeYears } from './time-machine';
import { TimeMachine, type OpenEntry } from './TimeMachine';

const load = (params: string) => async () => {
  const body = await api<OnThisDayResult>('/api/on-this-day?' + params);
  if (!body || !Array.isArray(body.years) || typeof body.day !== 'string')
    throw new Error('Unexpected response.');
  return body;
};

export function OnThisDay({
  query,
  timezone,
  archiveEmpty,
  onOpenImport,
}: PanelProps) {
  const headingId = useId();
  const label = selectionLabel(query);
  const period = selectionPhrase(query);
  const wholeHistory = isAllHistory(query);
  // A month-and-day other than today's, or null for today.
  const [picked, setPicked] = useState<string | null>(null);
  const [detail, setDetail] = useState<PanelDetail | null>(null);
  const today = useQuery({
    queryKey: ['on-this-day', query],
    queryFn: load(query),
  });
  const todayDay = today.data?.day;
  const monthDay =
    picked && todayDay && picked !== todayDay.slice(5) ? picked : null;
  const params =
    monthDay && todayDay
      ? `${query}&day=${dayIn(Number(todayDay.slice(0, 4)), monthDay)}`
      : query;
  const other = useQuery({
    queryKey: ['on-this-day', params],
    queryFn: load(params),
    enabled: !!monthDay,
  });
  const shown = monthDay ? other : today;
  const data = shown.data;
  const current = monthDay ?? todayDay?.slice(5);
  const step = (amount: number) => {
    if (!current) return;
    setPicked(shiftMonthDay(current, amount));
  };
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
      className="panel moments-panel on-this-day"
      aria-labelledby={headingId}
      data-moment={moment.state}
    >
      <header className="moments-panel-head">
        <h2 className="sr-only" id={headingId}>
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
            className="moments-step"
            aria-label="Previous day"
            disabled={!current}
            onClick={() => step(-1)}
          >
            <ChevronLeft size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="moments-step"
            disabled={!monthDay}
            onClick={() => setPicked(null)}
          >
            Today
          </button>
          <button
            type="button"
            className="moments-step"
            aria-label="Next day"
            disabled={!current}
            onClick={() => step(1)}
          >
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        </div>
      </header>
      {archiveEmpty && !tapes.length ? (
        <EmptyArchiveState
          variant="compact"
          title="Your archive is empty"
          description="Import your Spotify listening history to revisit what you played on this date in earlier years."
          onImport={onOpenImport}
        />
      ) : (
        <>
          <QueryFeedback query={shown} label="Looking up this date…" />
          {data && !tapes.length && (
            <Empty data={data} period={wholeHistory ? null : period} />
          )}
        </>
      )}
      {data && tapes.length > 0 && (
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
        />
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
}: {
  data: OnThisDayResult;
  period: string | null;
}) {
  const year = Number(data.day.slice(0, 4));
  const first = data.first_day ? Number(data.first_day.slice(0, 4)) : null;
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
  );
}
