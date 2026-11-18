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
import { StoryArtwork } from '../listening-stories/StoryArtwork';
import { PanelDetails } from './PanelDetails';
import {
  contentLabel,
  dayIn,
  historyQuery,
  listens,
  measuredTime,
  monthDayName,
  panelQuery,
  ranking,
  shiftMonthDay,
  weekday,
  type PanelDetail,
  type PanelProps,
} from './panel-query';

// Years listed before the disclosure: the panel stays short above the timeline.
const SHOWN = 2;
const load = (params: string) => async () => {
  const body = await api<OnThisDayResult>('/api/on-this-day?' + params);
  if (!body || !Array.isArray(body.years) || typeof body.day !== 'string')
    throw new Error('Unexpected response.');
  return body;
};

export function OnThisDay({ query, timezone, ready }: PanelProps) {
  const headingId = useId();
  const base = panelQuery(query);
  // A month-and-day other than today's, or null for today.
  const [picked, setPicked] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [detail, setDetail] = useState<PanelDetail | null>(null);
  const today = useQuery({
    queryKey: ['on-this-day', base],
    queryFn: load(base),
    enabled: ready,
  });
  const todayDay = today.data?.day;
  const monthDay =
    picked && todayDay && picked !== todayDay.slice(5) ? picked : null;
  const params =
    monthDay && todayDay
      ? `${base}&day=${dayIn(Number(todayDay.slice(0, 4)), monthDay)}`
      : base;
  const other = useQuery({
    queryKey: ['on-this-day', params],
    queryFn: load(params),
    enabled: ready && !!monthDay,
  });
  const shown = monthDay ? other : today;
  const data = shown.data;
  const current = monthDay ?? todayDay?.slice(5);
  const step = (amount: number) => {
    if (!current) return;
    setPicked(shiftMonthDay(current, amount));
    setExpanded(false);
  };
  const open = (kind: CatalogKind, item: OnThisDayEntry, day: string) =>
    setDetail({ kind, item: ranking(item), query: historyQuery(base, day) });
  const years = data?.years ?? [];
  const visible = expanded ? years : years.slice(0, SHOWN);
  return (
    <section
      className="panel home-panel on-this-day"
      aria-labelledby={headingId}
    >
      <header className="home-panel-head">
        <div>
          <span className="eyebrow">
            EARLIER YEARS · ALL HISTORY ·{' '}
            {contentLabel(
              new URLSearchParams(base).get('content'),
            ).toUpperCase()}
          </span>
          <h2 id={headingId}>On this day</h2>
          {current && (
            <p className="home-panel-lead">
              {monthDayName(current)}
              {!monthDay && <span> · today</span>}
            </p>
          )}
        </div>
        <div
          className="home-panel-steps"
          role="group"
          aria-label="Choose a day"
        >
          <button
            type="button"
            aria-label="Previous day"
            disabled={!current}
            onClick={() => step(-1)}
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={!monthDay}
            onClick={() => {
              setPicked(null);
              setExpanded(false);
            }}
          >
            Today
          </button>
          <button
            type="button"
            aria-label="Next day"
            disabled={!current}
            onClick={() => step(1)}
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      </header>
      <QueryFeedback query={shown} label="Looking up this date…" />
      {data && !years.length && <Empty data={data} />}
      {data && !!years.length && (
        <>
          <ol className="otd-years">
            {visible.map((year) => (
              <li key={year.day}>
                <Year year={year} media={data.media} open={open} />
              </li>
            ))}
          </ol>
          {years.length > SHOWN && (
            <button
              type="button"
              className="home-panel-more"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? 'Show fewer years' : `Show all ${years.length} years`}
            </button>
          )}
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

function Empty({ data }: { data: OnThisDayResult }) {
  const year = Number(data.day.slice(0, 4));
  const first = data.first_day ? Number(data.first_day.slice(0, 4)) : null;
  return (
    <div className="home-panel-empty">
      {first === null ? (
        <p>Nothing is recorded for this content yet.</p>
      ) : first >= year ? (
        <p>
          Your recorded history starts in {first}, so there are no earlier years
          to look back on yet.
        </p>
      ) : (
        <>
          <p>No records on this date in earlier years.</p>
          <p className="home-panel-note">
            {data.day.endsWith('02-29')
              ? '29 February only occurs in leap years. '
              : ''}
            A date without records isn’t proof that nothing was played.
          </p>
        </>
      )}
    </div>
  );
}

function Year({
  year,
  media,
  open,
}: {
  year: OnThisDayYear;
  media: Record<string, StoryMedia>;
  open: (kind: CatalogKind, item: OnThisDayEntry, day: string) => void;
}) {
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
            <StoryArtwork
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
                <small>
                  {item.artist || 'Unknown artist'} · {listens(item.events)}
                </small>
              )}
            </div>
            {kind === 'artist' && (
              <small className="otd-count">{listens(item.events)}</small>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
  return (
    <article className="otd-year" aria-labelledby={id}>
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
          <p className="home-panel-note">No artist names recorded.</p>
        )}
        {!!year.songs.length && list('track', 'Top songs', year.songs)}
      </div>
    </article>
  );
}
