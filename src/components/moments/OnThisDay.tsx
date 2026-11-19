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
import { PanelArt } from './PanelArt';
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
  // The card's picture: the latest earlier year's top artist, else its top song.
  const lead = years[0]?.artists[0]
    ? ({ kind: 'artist', entity: years[0].artists[0] } as const)
    : years[0]?.songs[0]
      ? ({ kind: 'track', entity: years[0].songs[0] } as const)
      : null;
  return (
    <section
      className={`panel home-panel on-this-day${expanded ? ' is-open' : ''}`}
      aria-labelledby={headingId}
    >
      <PanelArt media={data?.media} kind={lead?.kind} entity={lead?.entity} />
      <header className="home-panel-head">
        <h2 id={headingId}>On this day</h2>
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
            <ChevronLeft size={14} aria-hidden="true" />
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
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        </div>
      </header>
      <p className="home-panel-sub">
        {current && (
          <>
            <strong>{monthDayName(current)}</strong>
            {!monthDay && ' · today'} ·{' '}
          </>
        )}
        all history · {contentLabel(new URLSearchParams(base).get('content'))}
      </p>
      <QueryFeedback query={shown} label="Looking up this date…" />
      {data && !years.length && <Empty data={data} />}
      {data && !!years.length && (
        <>
          {expanded ? (
            <>
              <ol className="otd-years">
                {years.map((year) => (
                  <li key={year.day}>
                    <Year year={year} media={data.media} open={open} />
                  </li>
                ))}
              </ol>
              <p className="home-panel-note">
                Earlier years only, from your full recorded history: the Period
                and minimum-duration filters don’t apply. A year without records
                on this date isn’t listed, which isn’t proof that nothing was
                played.
              </p>
            </>
          ) : (
            <Latest year={years[0]} media={data.media} open={open} />
          )}
          <button
            type="button"
            className="home-panel-more"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded
              ? 'Show less'
              : years.length > 1
                ? `Show all ${years.length} years`
                : `Show more from ${years[0].year}`}
          </button>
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

type YearProps = {
  year: OnThisDayYear;
  media: Record<string, StoryMedia>;
  open: (kind: CatalogKind, item: OnThisDayEntry, day: string) => void;
};

/** The most recent earlier year in short: totals, the top artist and the top song. */
function Latest({ year, media, open }: YearProps) {
  const id = useId();
  const top = (kind: 'artist' | 'track', item?: OnThisDayEntry) =>
    item && (
      <li>
        <Frame
          media={media[`${kind}:${item.key}`]}
          name={item.name}
          identity={item.key}
        />
        <button
          type="button"
          className="name-button"
          onClick={() => open(kind, item, year.day)}
        >
          {item.name}
        </button>
        <small>{listens(item.events)}</small>
      </li>
    );
  return (
    <article className="otd-latest" aria-labelledby={id}>
      <div className="otd-year-head">
        <h3 id={id}>{year.year}</h3>
        <p>
          {listens(year.events)} counted ·{' '}
          {measuredTime(year.measured_ms, year.measured_events)}
        </p>
      </div>
      {year.artists.length || year.songs.length ? (
        <ul className="otd-tops">
          {top('artist', year.artists[0])}
          {top('track', year.songs[0])}
        </ul>
      ) : (
        <p className="home-panel-note">No artist names recorded.</p>
      )}
    </article>
  );
}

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
  // Each year gets its own picture: its top artist, else its top song.
  const pictured = year.artists[0]
    ? { kind: 'artist', item: year.artists[0] }
    : year.songs[0]
      ? { kind: 'track', item: year.songs[0] }
      : null;
  return (
    <article className="otd-year" aria-labelledby={id}>
      {/* Decorative: the same name and picture lead the year's list. */}
      <div className="otd-year-art" aria-hidden="true">
        {pictured ? (
          <Frame
            media={media[`${pictured.kind}:${pictured.item.key}`]}
            name={pictured.item.name}
            identity={pictured.item.key}
            width="240px"
          />
        ) : (
          <span className="frame otd-year-blank" />
        )}
      </div>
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
            <p className="home-panel-note">No artist names recorded.</p>
          )}
          {!!year.songs.length && list('track', 'Top songs', year.songs)}
        </div>
      </div>
    </article>
  );
}
