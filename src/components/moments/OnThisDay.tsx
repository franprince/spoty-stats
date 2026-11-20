import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type {
  OnThisDay as OnThisDayResult,
  OnThisDayEntry,
  OnThisDayYear,
} from '../../shared/on-this-day';
import type { StoryMedia } from '../../shared/listening-stories';
import type { CatalogKind } from '../../shared/types';
import { api } from '../../api';
import { QueryFeedback } from '../QueryFeedback';
import { Frame } from '../home/Frame';
import {
  isAllHistory,
  selectionLabel,
  selectionPhrase,
} from '../filters/selection-label';
import { PanelDetails } from './PanelDetails';
import {
  contentLabel,
  dayIn,
  historyQuery,
  listens,
  measuredTime,
  monthDayName,
  ranking,
  shiftMonthDay,
  weekday,
  type PanelDetail,
  type PanelProps,
} from './panel-query';

const load = (params: string) => async () => {
  const body = await api<OnThisDayResult>('/api/on-this-day?' + params);
  if (!body || !Array.isArray(body.years) || typeof body.day !== 'string')
    throw new Error('Unexpected response.');
  return body;
};

export function OnThisDay({ query, timezone }: PanelProps) {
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
  const open = (kind: CatalogKind, item: OnThisDayEntry, day: string) =>
    setDetail({ kind, item: ranking(item), query: historyQuery(query, day) });
  const years = data?.years ?? [];
  return (
    <section
      className="panel moments-panel on-this-day"
      aria-labelledby={headingId}
    >
      <header className="moments-panel-head">
        <h2 id={headingId}>On this day</h2>
        <div
          className="moments-panel-steps"
          role="group"
          aria-label="Choose a day"
        >
          <button
            type="button"
            aria-label="Previous day"
            disabled={!current}
            onClick={() => step(-1)}
          >
            <ChevronLeft size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={!monthDay}
            onClick={() => setPicked(null)}
          >
            Today
          </button>
          <button
            type="button"
            aria-label="Next day"
            disabled={!current}
            onClick={() => step(1)}
          >
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        </div>
      </header>
      <p className="moments-panel-sub">
        {current && (
          <>
            <strong>{monthDayName(current)}</strong>
            {!monthDay && ' · today'} ·{' '}
          </>
        )}
        {label} · {contentLabel(new URLSearchParams(query).get('content'))}
      </p>
      <QueryFeedback query={shown} label="Looking up this date…" />
      {data && !years.length && (
        <Empty data={data} period={wholeHistory ? null : period} />
      )}
      {data && !!years.length && (
        <>
          <ol className="otd-years">
            {years.map((year) => (
              <li key={year.day}>
                <Year year={year} media={data.media} open={open} />
              </li>
            ))}
          </ol>
          <p className="moments-panel-note">
            Earlier years only,{' '}
            {wholeHistory
              ? 'from your full recorded history.'
              : `within ${period}.`}{' '}
            A year without records on this date isn’t listed, which isn’t proof
            that nothing was played.
          </p>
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

type YearProps = {
  year: OnThisDayYear;
  media: Record<string, StoryMedia>;
  open: (kind: CatalogKind, item: OnThisDayEntry, day: string) => void;
};

function Year({ year, media, open }: YearProps) {
  const id = useId();
  const list = (
    kind: 'artist' | 'track',
    title: string,
    items: OnThisDayEntry[],
  ) => (
    <div>
      <h4>{title}</h4>
      <ol>
        {items.map((item) => (
          <li key={item.key}>
            <Frame
              className="otd-art"
              media={media[`${kind}:${item.key}`]}
              name={item.name}
              identity={item.key}
            />
            <div>
              <button
                type="button"
                className="name-button"
                onClick={() => open(kind, item, year.day)}
              >
                {item.name}
              </button>
              {kind === 'track' && (
                <small>{item.artist || 'Unknown artist'}</small>
              )}
            </div>
            <small className="otd-count">{listens(item.events)}</small>
          </li>
        ))}
      </ol>
    </div>
  );
  // A year is pictured by its top artist, else its top song, but only when that
  // one has saved artwork: a blank square would say nothing, so without it the
  // year leads with its heading.
  const lead = year.artists[0]
    ? { kind: 'artist', item: year.artists[0] }
    : year.songs[0]
      ? { kind: 'track', item: year.songs[0] }
      : null;
  const pictured =
    lead && media[`${lead.kind}:${lead.item.key}`]?.image ? lead : null;
  return (
    <article
      className={`otd-year${pictured ? '' : ' no-art'}`}
      aria-labelledby={id}
    >
      {/* Decorative: the same name and picture lead the year's list. */}
      {pictured && (
        <div className="otd-year-art" aria-hidden="true">
          <Frame
            media={media[`${pictured.kind}:${pictured.item.key}`]}
            name={pictured.item.name}
            identity={pictured.item.key}
            width="240px"
          />
        </div>
      )}
      <div className="otd-year-body">
        <div className="otd-year-head">
          <h3 id={id}>{year.year}</h3>
          <p>
            {weekday(year.day)} · {listens(year.events)} counted ·{' '}
            {measuredTime(year.measured_ms, year.measured_events)}
          </p>
        </div>
        <div className="otd-lists">
          {year.artists.length ? (
            list('artist', 'Top artists', year.artists)
          ) : (
            <p className="moments-panel-note">No artist names recorded.</p>
          )}
          {!!year.songs.length && list('track', 'Top songs', year.songs)}
        </div>
      </div>
    </article>
  );
}
