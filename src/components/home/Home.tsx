import {
  lazy,
  Suspense,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { flushSync } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import type { HomeTimeline } from '../../shared/home-timeline';
import { api } from '../../api';
import {
  isAllHistory,
  selectionLabel,
  selectionPhrase,
} from '../filters/selection-label';
import { dayName } from '../moments/panel-query';
import { identityColor } from '../motion/identityColor';
import { useMoment } from '../motion/useMoment';
import { QueryFeedback } from '../QueryFeedback';
import { monthName } from './format';
import { LeaderDetail } from './LeaderDetail';
import { MonthDetail } from './MonthDetail';
import { MonthScrubber } from './MonthScrubber';
import { useTimelineNames } from './timeline-names';
import './home.css';

// The latest week's favorite: its own chunk, loaded as it nears the screen.
const WeekFavorite = lazy(() =>
  import('./WeekFavorite').then((module) => ({
    default: module.WeekFavorite,
  })),
);

type Props = {
  query: string;
  timezone: string;
  onPlayStory: (month: string) => void;
  onOpenData?: () => void;
  onOpenChapters?: () => void;
  onOpenWeekly?: () => void;
};

export function Home(props: Props) {
  // Keyed on the query: a new selection closes any open month and opens on
  // its summary.
  return <HomeView key={props.query} {...props} />;
}

function HomeView({
  query,
  timezone,
  onPlayStory,
  onOpenData,
  onOpenChapters,
  onOpenWeekly,
}: Props) {
  const timeline = useQuery({
    queryKey: ['home-timeline', query],
    queryFn: () => api<HomeTimeline>('/api/home-timeline?' + query),
  });
  const [picked, setPicked] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const summaryHeading = useRef<HTMLHeadingElement>(null);
  const data = timeline.data;
  // Life chapters and era names: their own chunk and requests, after the timeline.
  const { names, loader } = useTimelineNames(!!data);
  const listened = data?.months.filter((m) => m.events > 0) ?? [];
  const shown = !!data && listened.length > 0;
  // The page's one moment: the timeline rises and its clock rolls in, once a
  // session. It starts with the timeline's first drawing, not before.
  const moment = useMoment('home', top, { ready: shown });
  // Until a month is picked, the view is the summary of the whole selection.
  const selected = listened.find((m) => m.month === picked);
  const label = selectionLabel(query);
  // The view's one accent is its leading artist's colour; the top bar's
  // marker follows it for as long as Home is shown.
  const leader = shown ? (selected ?? data.summary).leaders[0]?.key : undefined;
  const accent = leader ? identityColor(leader) : undefined;
  useLayoutEffect(() => {
    if (!accent) return;
    const root = document.documentElement;
    root.style.setProperty('--view-accent', accent);
    return () => {
      root.style.removeProperty('--view-accent');
    };
  }, [accent]);
  const select = (month: string, how: 'pointer' | 'keys') => {
    setPicked(month);
    // A clicked bar opens its month: bring the timeline and the month below
    // it into view. Arrow keys and drags browse in place, so the page stays
    // where the focus is.
    if (how === 'pointer')
      top.current?.scrollIntoView?.({
        block: 'start',
        behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)')
          .matches
          ? 'auto'
          : 'smooth',
      });
  };
  const back = () => {
    // Back leaves with the month view, so focus moves to the summary's heading.
    flushSync(() => setPicked(null));
    summaryHeading.current?.focus();
  };
  return (
    <div
      className="home"
      ref={top}
      data-moment={moment.state}
      style={
        accent ? ({ '--view-accent': accent } as CSSProperties) : undefined
      }
    >
      <QueryFeedback
        query={timeline}
        label="Gathering your monthly timeline…"
        layout="cards"
      />
      {data && !listened.length && (
        <div className="home-empty">
          <p>No listening in this selection.</p>
          {onOpenData && (
            <button type="button" onClick={onOpenData}>
              Open your data
            </button>
          )}
        </div>
      )}
      {loader}
      {/* The cap limits the timeline under either view; the summary counts
          every listen. */}
      {shown && data.truncated && (
        <p className="home-notice" role="note">
          The timeline shows the latest 240 months.
        </p>
      )}
      {shown && (
        <MonthScrubber
          months={data.months}
          selected={selected?.month ?? null}
          onSelect={select}
          names={names}
          total={data.summary.events}
          since={
            isAllHistory(query) && data.from
              ? `counted listens since ${dayName(data.from)}`
              : `counted listens in ${selectionPhrase(query)}`
          }
          moment={moment}
        />
      )}
      {shown &&
        (selected ? (
          <MonthDetail
            key={selected.month}
            month={selected}
            months={data.months}
            bounded={data.truncated || !!data.period.from}
            media={data.media}
            query={query}
            period={data.period}
            timezone={timezone}
            onPlayStory={onPlayStory}
            names={names}
            onOpenChapters={onOpenChapters}
            selection={label}
            onBack={back}
          />
        ) : (
          <LeaderDetail
            counts={data.summary}
            name={label}
            noun="selection"
            media={data.media}
            query={query}
            timezone={timezone}
            headingRef={summaryHeading}
          />
        ))}
      {/* Life chapters load after the timeline: below the summary or month
          view, their arrival moves nothing above it. */}
      {shown && names && (
        <names.Chapters
          names={names}
          months={data.months.map((m) => m.month)}
        />
      )}
      {shown && (
        // Space for the card is held, so nothing below moves when it arrives.
        <Suspense fallback={<div className="home-week" />}>
          <WeekFavorite
            query={query}
            timezone={timezone}
            onOpenWeekly={onOpenWeekly}
          />
        </Suspense>
      )}
      {shown && (
        <p className="home-footnote">
          Share is an artist’s counted listens divided by all counted listens{' '}
          {selected ? 'that month' : 'in the selection'}.
          {selected?.partial &&
            ` ${monthName(selected.month)} is a partial month${
              data.to?.startsWith(selected.month)
                ? `: records run through ${data.to}`
                : ''
            }.`}{' '}
          Where no portrait or cover is saved, the frame shows the first letters
          of the name on its colour.
        </p>
      )}
    </div>
  );
}
