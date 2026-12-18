import { memo, useMemo, useState, type CSSProperties } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api';
import type {
  FavoriteTimeline,
  FavoriteRank,
  StoryMedia,
} from '../../shared/listening-stories';
import {
  expandFavoriteTimeline,
  type FavoriteKind,
  type FavoriteMetric,
  type FavoriteTimelinePart,
} from '../../shared/listening-stories-favorites';
import { identityColor } from '../motion/identityColor';
import { useStoryPlayback } from '../motion/useStoryPlayback';
import { StoryControls } from '../motion/StoryControls';
import { EntityDetailsDialog } from '../EntityDetailsDialog';
import { QueryFeedback } from '../QueryFeedback';
import { useShown } from '../use-shown';
import { responsiveImage } from '../spotify-image';
import './favorites-stage.css';

export const Favorites = memo(function Favorites({ query }: { query: string }) {
  const [kind, setKind] = useState<FavoriteKind>('artist');
  const [metric, setMetric] = useState<FavoriteMetric>('events');
  const { ref, shown, show } = useShown<HTMLElement>();
  // Each timeline is its own request: one kind, one measure, only once shown.
  const result = useQuery({
    queryKey: ['listening-stories', query, 'favorites', kind, metric],
    queryFn: () => {
      const params = new URLSearchParams(query);
      params.set('kind', kind);
      params.set('metric', metric);
      return api<FavoriteTimelinePart>(
        '/api/listening-stories/favorites?' + params,
      );
    },
    enabled: shown,
  });
  const part = result.data;
  const timeline = useMemo(() => part && expandFavoriteTimeline(part), [part]);
  return (
    <section
      ref={ref}
      onFocusCapture={show}
      className="ui-panel story-panel favorites-panel"
    >
      <div className="favorites-heading">
        <div>
          <span className="favorites-kicker">THE ROTATION</span>
          <h2>New favorites & changing loyalties</h2>
          <p>Press play. Watch your favorites trade places.</p>
        </div>
        <span className="favorites-window-badge">28-day rankings</span>
      </div>
      <div className="story-fields">
        <label>
          Follow{' '}
          <select
            value={kind}
            onChange={(event) => setKind(event.target.value as typeof kind)}
          >
            <option value="artist">Artists</option>
            <option value="track">Tracks</option>
          </select>
        </label>
        <label>
          Ranking measure{' '}
          <select
            value={metric}
            onChange={(event) => setMetric(event.target.value as typeof metric)}
          >
            <option value="events">Recorded events</option>
            <option value="hours">Measured hours</option>
          </select>
        </label>
      </div>
      <div className="favorites-timeline" data-loaded={!!timeline}>
        <QueryFeedback
          query={result}
          label="Reading your favorites timeline…"
          layout="story"
        />
        {part && timeline && (
          <FavoriteStory
            key={`${query}:${kind}:${metric}`}
            timeline={timeline}
            query={query}
            media={part.media}
          />
        )}
      </div>
    </section>
  );
});

function FavoriteStory({
  timeline,
  query,
  media,
}: {
  timeline: FavoriteTimeline;
  query: string;
  media: Record<string, StoryMedia>;
}) {
  const { attachRef, ...playback } = useStoryPlayback({
    count: timeline.windows.length,
    datasetKey: `${query}:${timeline.kind}:${timeline.metric}`,
    durationMs: Math.max(18000, (timeline.windows.length - 1) * 650),
  });
  const [detail, setDetail] = useState<FavoriteRank | null>(null);
  const [momentId, setMomentId] = useState('');
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const [momentsOpen, setMomentsOpen] = useState(false);
  const window = timeline.windows[playback.index];
  const selectedMoment = timeline.moments.find((item) => item.id === momentId);
  const currentMoments = timeline.moments.filter(
    (item) => item.day === window?.to,
  );
  const names = useMemo(
    () =>
      new Map(
        timeline.windows.flatMap((item) =>
          item.ranks.map((rank) => [rank.key, rank.name] as const),
        ),
      ),
    [timeline],
  );
  const momentNames = (keys: string[]) =>
    keys.map((key) => names.get(key) || 'Additional co-leader').join(' & ');
  const featured = useMemo(() => {
    if (!analysisOpen) return [];
    const candidates = new Map<
      string,
      { item: FavoriteRank; appearances: number }
    >();
    for (const period of timeline.windows)
      for (const rank of period.ranks) {
        if (!period.supported || rank.rank > 3) continue;
        const prior = candidates.get(rank.key);
        candidates.set(rank.key, {
          item: rank,
          appearances: (prior?.appearances || 0) + 1,
        });
      }
    return [...candidates.values()]
      .sort(
        (a, b) =>
          b.appearances - a.appearances || a.item.key.localeCompare(b.item.key),
      )
      .slice(0, 12)
      .map((value) => value.item);
  }, [analysisOpen, timeline]);
  const currentRows = window?.ranks.slice(0, 6) ?? [];
  const stageRows = [
    ...new Map(
      timeline.windows
        .slice(Math.max(0, playback.index - 1), playback.index + 2)
        .flatMap((period) => period.ranks.slice(0, 6))
        .map((item) => [item.key, item]),
    ).values(),
  ];
  const stageMaximum = useMemo(
    () =>
      Math.max(
        1,
        ...timeline.windows.flatMap((period) =>
          period.ranks
            .slice(0, 6)
            .map((item) =>
              timeline.metric === 'events'
                ? item.events
                : item.measured_ms / 3600000,
            ),
        ),
      ),
    [timeline],
  );
  const unit = timeline.metric === 'events' ? 'events' : 'hours';
  const stageValue = (item: FavoriteRank) =>
    timeline.metric === 'events' ? item.events : item.measured_ms / 3600000;
  const displayValue = (item: FavoriteRank) =>
    stageValue(item).toLocaleString(undefined, {
      maximumFractionDigits: timeline.metric === 'events' ? 0 : 1,
    });
  const shownWindows = timeline.windows;
  const width = 720,
    height = 180;
  const firstDay = Date.parse(shownWindows[0]?.to || '1970-01-01');
  const lastDay = Date.parse(shownWindows.at(-1)?.to || '1970-01-01');
  const x = (index: number) =>
    lastDay === firstDay
      ? width / 2
      : ((Date.parse(shownWindows[index].to) - firstDay) * width) /
        (lastDay - firstDay);
  const y = (rank: number) => ((rank - 1) * height) / 9;
  const seriesGeometry = useMemo(() => {
    if (!analysisOpen)
      return new Map<
        string,
        { d: string; points: { key: string; x: number; y: number }[] }
      >();
    const first = Date.parse(timeline.windows[0]?.to || '1970-01-01');
    const last = Date.parse(timeline.windows.at(-1)?.to || '1970-01-01');
    const xAt = (day: string) =>
      last === first
        ? width / 2
        : ((Date.parse(day) - first) * width) / (last - first);
    const yAt = (rank: number) => ((rank - 1) * height) / 9;

    return new Map(
      featured.map((item) => {
        const segments: string[] = [];
        const points: { key: string; x: number; y: number }[] = [];
        let run: { key: string; x: number; y: number }[] = [];

        const flushRun = () => {
          if (run.length === 1) {
            points.push(run[0]);
          } else if (run.length > 1) {
            segments.push(
              run
                .map(
                  (point, pointIndex) =>
                    `${pointIndex === 0 ? 'M' : 'L'}${point.x},${point.y}`,
                )
                .join(' '),
            );
          }
          run = [];
        };

        timeline.windows.forEach((period, windowIndex) => {
          const rank = period.ranks.find((value) => value.key === item.key);
          if (!period.supported || !rank || rank.rank > 10) {
            flushRun();
            return;
          }
          run.push({
            key: `${windowIndex}:${period.to}`,
            x: xAt(period.to),
            y: yAt(rank.rank),
          });
        });
        flushRun();

        return [item.key, { d: segments.join(' '), points }] as const;
      }),
    );
  }, [analysisOpen, timeline, featured, width, height]);

  return (
    <article ref={attachRef}>
      {!window ? (
        <p>No ranking windows in this selection.</p>
      ) : (
        <>
          <div
            className="favorites-stage"
            data-reduced-motion={playback.reducedMotion}
          >
            <div className="favorites-stage-heading">
              <div>
                <span className="favorites-kicker">
                  {timeline.kind === 'artist' ? 'ARTIST' : 'TRACK'} CHART
                </span>
                <strong>
                  {new Date(`${window.to}T12:00:00Z`).toLocaleDateString(
                    undefined,
                    {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                      timeZone: 'UTC',
                    },
                  )}
                </strong>
              </div>
              <span>
                {playback.playing
                  ? 'Playing your archive'
                  : 'Your recorded rotation'}
                <small>
                  {window.from} → {window.to}
                </small>
              </span>
            </div>
            <div
              className="favorites-race"
              style={{ height: Math.max(1, currentRows.length) * 82 }}
              aria-label={`Top ${currentRows.length} ${timeline.kind === 'artist' ? 'artists' : 'tracks'}, ranked by recorded ${unit}`}
            >
              {stageRows.map((item) => {
                const place = currentRows.findIndex(
                  (current) => current.key === item.key,
                );
                const current = currentRows[place] ?? item;
                const artwork = media[`${timeline.kind}:${item.key}`];
                return (
                  <button
                    key={item.key}
                    className={`favorites-racer${current.rank === 1 ? ' is-leading' : ''}`}
                    aria-hidden={place < 0}
                    tabIndex={place < 0 ? -1 : 0}
                    aria-label={`${current.name}, rank ${current.rank}, ${displayValue(current)} ${unit}. Open details`}
                    onClick={() => setDetail(current)}
                    style={
                      {
                        '--favorite-color': identityColor(item.key),
                        transform: `translate3d(0, ${Math.max(0, place < 0 ? 6 : place) * 82}px, 0)`,
                        opacity: place < 0 ? 0 : 1,
                        pointerEvents: place < 0 ? 'none' : undefined,
                      } as CSSProperties
                    }
                  >
                    <span className="favorites-rank">
                      {String(current.rank).padStart(2, '0')}
                    </span>
                    <FavoriteCover media={artwork} name={current.name} />
                    <span className="favorites-racer-content">
                      <span className="favorites-racer-title">
                        <strong>{current.name}</strong>
                        <span className="favorites-racer-value">
                          {displayValue(current)}
                          <small>{unit}</small>
                        </span>
                      </span>
                      <span className="favorites-racer-subtitle">
                        {artwork?.artist ||
                          (current.rank === 1
                            ? window.leaders.length > 1
                              ? 'Sharing the lead'
                              : 'Leading this window'
                            : `${((timeline.metric === 'events' ? current.share : current.time_share) * 100).toFixed(1)}% of ${timeline.metric === 'events' ? 'recorded events' : 'measured hours'}`)}
                      </span>
                      <span className="favorites-bar-track">
                        <span
                          className="favorites-bar"
                          style={{
                            transform: `scaleX(${stageValue(current) / stageMaximum})`,
                          }}
                        />
                      </span>
                    </span>
                  </button>
                );
              })}
              {!currentRows.length && (
                <p className="favorites-no-ranks">
                  No recorded ranks in this window.
                </p>
              )}
            </div>
            <div className="favorites-stage-footer">
              <span>
                {window.supported ? 'Recorded favorites' : 'Limited evidence'} ·{' '}
                {window.active_days} listening days
              </span>
              <span>Equal values share a rank</span>
            </div>
          </div>
          <div className="favorites-playback">
            <StoryControls
              playback={playback}
              label="Favorite timeline"
              valueLabel={`${window.from} → ${window.to}`}
            />
          </div>
          {currentMoments.slice(0, 1).map((moment) => (
            <p className="favorites-spotlight" key={moment.id}>
              <span>IN THIS WINDOW</span>
              <strong>{momentNames(moment.keys)}</strong> · {moment.type}
            </p>
          ))}
          <details
            className="favorites-analysis"
            onToggle={(e) => {
              const open = e.currentTarget.open;
              setAnalysisOpen(open);
              if (!open) setMomentsOpen(false);
            }}
          >
            <summary>
              Explore rank history, numbers & listening evidence
            </summary>
            {analysisOpen && (
              <>
                <p>
                  “Favorite” means a leading recorded listening value. Weekly
                  checkpoints compare rolling 28-day windows; overlapping
                  windows are not independent evidence of persistence. The stage
                  shows up to six entries and preserves shared rank labels for
                  ties; full displayed ranks follow below. Bars share one scale
                  across the timeline.
                </p>
                <p>
                  {window.events.toLocaleString()} events over{' '}
                  {window.active_days} recorded days.{' '}
                  {window.supported
                    ? 'Adequately observed ranking window.'
                    : 'Sparse window: milestone conclusions withheld.'}{' '}
                  Tied values retain shared ranks.{' '}
                  {window.events
                    ? ((100 * window.measured_events) / window.events).toFixed(
                        1,
                      )
                    : '0'}
                  % of events have measured duration; unknown duration is
                  excluded from hours. The chart follows up to 12 identities
                  most often in the top three; the table shows this checkpoint’s
                  full displayed ranks.
                </p>
                <div
                  className="story-chart"
                  tabIndex={0}
                  role="img"
                  aria-label="Favorite rank histories, rank 1 at top through rank 10. Current values follow in the table."
                >
                  <svg viewBox="-28 -14 765 228">
                    {[1, 3, 5, 10].map((rank) => (
                      <g key={rank}>
                        <line
                          x1={0}
                          x2={width}
                          y1={y(rank)}
                          y2={y(rank)}
                          className="story-grid"
                        />
                        <text
                          x={-8}
                          y={y(rank) + 4}
                          textAnchor="end"
                          className="story-axis"
                        >
                          {rank}
                        </text>
                      </g>
                    ))}
                    {featured.map((item) => {
                      const geometry = seriesGeometry.get(item.key);
                      if (!geometry) return null;
                      const color = identityColor(item.key);
                      return (
                        <g key={item.key}>
                          {geometry.d && (
                            <path
                              d={geometry.d}
                              fill="none"
                              stroke={color}
                              strokeWidth={2}
                            >
                              <title>{item.name}</title>
                            </path>
                          )}
                          {geometry.points.map((point) => (
                            <circle
                              key={point.key}
                              cx={point.x}
                              cy={point.y}
                              r={3}
                              fill={color}
                            >
                              <title>{item.name}</title>
                            </circle>
                          ))}
                        </g>
                      );
                    })}
                    <line
                      x1={x(playback.index)}
                      x2={x(playback.index)}
                      y1={0}
                      y2={height}
                      className="story-cursor"
                    />
                    <text x={0} y={height + 26} className="story-axis">
                      {shownWindows[0]?.to}
                    </text>
                    <text
                      x={width}
                      y={height + 26}
                      textAnchor="end"
                      className="story-axis"
                    >
                      {shownWindows.at(-1)?.to}
                    </text>
                  </svg>
                </div>
                <p className="story-scroll-hint">
                  Scroll the rank chart sideways. Names and current values are
                  also listed below.
                </p>
                <div className="story-legend">
                  {featured.map((item) => (
                    <span key={item.key}>
                      <i style={{ background: identityColor(item.key) }} />
                      {item.name}
                    </span>
                  ))}
                </div>
                {currentMoments.map((moment) => (
                  <p className="story-callout" key={moment.id}>
                    <strong>
                      {momentNames(moment.keys)} · {moment.type}
                    </strong>{' '}
                    · {moment.evidence}
                  </p>
                ))}
                <div className="story-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Rank</th>
                        <th>{timeline.kind}</th>
                        <th>
                          {timeline.metric === 'events'
                            ? 'Events'
                            : 'Measured hours'}
                        </th>
                        <th>Share</th>
                        <th>First recorded</th>
                      </tr>
                    </thead>
                    <tbody>
                      {window.ranks.slice(0, 12).map((item) => (
                        <tr key={item.key}>
                          <td>{item.rank}</td>
                          <th>
                            <button onClick={() => setDetail(item)}>
                              {item.name}
                            </button>
                          </th>
                          <td>
                            {(timeline.metric === 'events'
                              ? item.events
                              : item.measured_ms / 3600000
                            ).toLocaleString(undefined, {
                              maximumFractionDigits: 1,
                            })}
                          </td>
                          <td>
                            {(
                              (timeline.metric === 'events'
                                ? item.share
                                : item.time_share) * 100
                            ).toFixed(1)}
                            %
                          </td>
                          <td>{item.first_recorded}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <details onToggle={(e) => setMomentsOpen(e.currentTarget.open)}>
                  <summary>
                    Supported favorite moments ({timeline.moments.length})
                  </summary>
                  {momentsOpen && (
                    <>
                      <div className="story-moments">
                        {timeline.moments.map((moment) => (
                          <button
                            key={moment.id}
                            aria-pressed={moment.id === momentId}
                            onClick={() => {
                              setMomentId(moment.id);
                              const index = timeline.windows.findIndex(
                                (item) => item.to === moment.day,
                              );
                              if (index >= 0) playback.seek(index);
                            }}
                          >
                            {moment.day} · {moment.type}
                          </button>
                        ))}
                      </div>
                      {selectedMoment && (
                        <div className="story-callout">
                          <strong>
                            {momentNames(selectedMoment.keys)} ·{' '}
                            {selectedMoment.type}
                          </strong>
                          <p>{selectedMoment.evidence}</p>
                          <p>{selectedMoment.follow_up}</p>
                          <p>
                            Previous leaders:{' '}
                            {selectedMoment.previous_leaders
                              .map((key) => names.get(key) || key)
                              .join(', ') || 'None supported'}
                            .
                          </p>
                        </div>
                      )}
                    </>
                  )}
                </details>
              </>
            )}
          </details>
        </>
      )}
      <EntityDetailsDialog
        detail={
          detail
            ? {
                kind: timeline.kind,
                item: {
                  key: detail.key,
                  name: detail.name,
                  artist: timeline.kind === 'artist' ? detail.name : '',
                },
              }
            : null
        }
        query={query}
        timezone={new URLSearchParams(query).get('timezone') || 'UTC'}
        onClose={() => setDetail(null)}
      />
    </article>
  );
}

function FavoriteCover({ media, name }: { media?: StoryMedia; name: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const image = media?.image;
  return (
    <span
      className={`favorites-cover${media?.artwork_kind === 'artist' ? ' is-portrait' : ''}`}
    >
      {image && failed !== image ? (
        <img
          src={image}
          {...responsiveImage(image)}
          alt={
            media?.artwork_kind === 'album'
              ? `${name} album cover`
              : `${name} artist image`
          }
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(image)}
        />
      ) : (
        <span
          className="favorites-cover-placeholder"
          aria-label={`No cached artwork for ${name}`}
        >
          {name.slice(0, 1).toUpperCase()}
          <small>♪</small>
        </span>
      )}
    </span>
  );
}
