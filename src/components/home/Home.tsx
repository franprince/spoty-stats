import { lazy, Suspense, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { HomeTimeline } from '../../shared/home-timeline';
import { api } from '../../api';
import { QueryFeedback } from '../QueryFeedback';
import { MonthDetail } from './MonthDetail';
import { MonthStrip } from './MonthStrip';
import { useTimelineNames } from './timeline-names';
import './home.css';

// On this day and Milestones: their own chunk and queries, after the timeline.
const HomePanels = lazy(() =>
  import('./HomePanels').then((module) => ({ default: module.HomePanels })),
);

type Props = {
  query: string;
  timezone: string;
  onPlayStory: (month: string) => void;
  onOpenData?: () => void;
  onOpenChapters?: () => void;
};

export function Home(props: Props) {
  // Keying on the query resets the selection to the latest month.
  return <HomeView key={props.query} {...props} />;
}

function HomeView({
  query,
  timezone,
  onPlayStory,
  onOpenData,
  onOpenChapters,
}: Props) {
  const timeline = useQuery({
    queryKey: ['home-timeline', query],
    queryFn: () => api<HomeTimeline>('/api/home-timeline?' + query),
  });
  const [picked, setPicked] = useState<string | null>(null);
  const data = timeline.data;
  // Life chapters and era names: their own chunk and requests, after the timeline.
  const { names, loader } = useTimelineNames(!!data);
  const listened = data?.months.filter((m) => m.events > 0) ?? [];
  const selected =
    listened.find((m) => m.month === picked) ?? listened[listened.length - 1];
  return (
    <div className="home">
      <Suspense fallback={null}>
        <HomePanels
          query={query}
          timezone={timezone}
          ready={!timeline.isPending}
        />
      </Suspense>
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
      {data && selected && (
        <>
          {data.truncated && (
            <p className="home-notice" role="note">
              Showing the latest 240 months.
            </p>
          )}
          <MonthStrip
            months={data.months}
            media={data.media}
            selected={selected.month}
            onSelect={setPicked}
            names={names}
          />
          <MonthDetail
            key={selected.month}
            month={selected}
            media={data.media}
            query={query}
            period={data.period}
            timezone={timezone}
            onPlayStory={onPlayStory}
            names={names}
            onOpenChapters={onOpenChapters}
          />
        </>
      )}
    </div>
  );
}
