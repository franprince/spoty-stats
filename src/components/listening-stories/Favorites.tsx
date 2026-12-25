import {
  memo,
  useCallback,
  useMemo,
  useState,
  type CSSProperties,
} from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api';
import type {
  FavoriteMoment,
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
import { Field, Select } from '../ui';
import { useShown } from '../use-shown';
import { responsiveImage } from '../spotify-image';
import './favorites-stage.css';

const CHART_WIDTH = 720;
const CHART_HEIGHT = 180;
const EMPTY_MOMENTS: FavoriteMoment[] = [];

const headingDateFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});
const integerFormatter = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 0,
});
const oneDecimalFormatter = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 1,
});

const rankY = (rank: number) => ((rank - 1) * CHART_HEIGHT) / 9;

type SeriesGeometry = Map<
  string,
  { d: string; points: { key: string; x: number; y: number }[] }
>;

const FavoriteRankChartLayers = memo(function FavoriteRankChartLayers({
  featured,
  seriesGeometry,
  firstDay,
  lastDay,
}: {
  featured: FavoriteRank[];
  seriesGeometry: SeriesGeometry;
  firstDay?: string;
  lastDay?: string;
}) {
  return (
    <>
      {[1, 3, 5, 10].map((rank) => (
        <g key={rank}>
          <line
            x1={0}
            x2={CHART_WIDTH}
            y1={rankY(rank)}
            y2={rankY(rank)}
            className="story-grid"
          />
          <text
            x={-8}
            y={rankY(rank) + 4}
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
              <path d={geometry.d} fill="none" stroke={color} strokeWidth={2}>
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
      <text x={0} y={CHART_HEIGHT + 26} className="story-axis">
        {firstDay}
      </text>
      <text
        x={CHART_WIDTH}
        y={CHART_HEIGHT + 26}
        textAnchor="end"
        className="story-axis"
      >
        {lastDay}
      </text>
    </>
  );
});

const FavoriteLegend = memo(function FavoriteLegend({
  featured,
}: {
  featured: FavoriteRank[];
}) {
  return (
    <div className="story-legend">
      {featured.map((item) => (
        <span key={item.key}>
          <i style={{ background: identityColor(item.key) }} />
          {item.name}
        </span>
      ))}
    </div>
  );
});

const FavoriteMomentsList = memo(function FavoriteMomentsList({
  moments,
  selectedMomentId,
  onSelectMoment,
}: {
  moments: FavoriteMoment[];
  selectedMomentId: string;
  onSelectMoment: (moment: FavoriteMoment) => void;
}) {
  return (
    <div className="story-moments">
      {moments.map((moment) => (
        <button
          key={moment.id}
          aria-pressed={moment.id === selectedMomentId}
          onClick={() => onSelectMoment(moment)}
        >
          {moment.day} · {moment.type}
        </button>
      ))}
    </div>
  );
});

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
        <Field label="Follow">
          <Select
            value={kind}
            onChange={(event) => setKind(event.target.value as typeof kind)}
          >
            <option value="artist">Artists</option>
            <option value="track">Tracks</option>
          </Select>
        </Field>
        <Field label="Ranking measure">
          <Select
            value={metric}
            onChange={(event) => setMetric(event.target.value as typeof metric)}
          >
            <option value="events">Recorded events</option>
            <option value="hours">Measured hours</option>
          </Select>
        </Field>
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
  const { momentsById, momentsByDay, windowIndexByDay, windowX } =
    useMemo(() => {
      const byId = new Map<string, FavoriteMoment>();
      const byDay = new Map<string, FavoriteMoment[]>();
      for (const moment of timeline.moments) {
        if (!byId.has(moment.id)) byId.set(moment.id, moment);
        const list = byDay.get(moment.day);
        if (list) list.push(moment);
        else byDay.set(moment.day, [moment]);
      }
      const indexByDay = new Map<string, number>();
      const parsedDays = timeline.windows.map((period, index) => {
        if (!indexByDay.has(period.to)) indexByDay.set(period.to, index);
        return Date.parse(period.to);
      });
      const firstDay = parsedDays[0] ?? 0;
      const lastDay = parsedDays.at(-1) ?? firstDay;
      const span = lastDay - firstDay;
      const xCoords = parsedDays.map((day) =>
        span === 0 ? CHART_WIDTH / 2 : ((day - firstDay) * CHART_WIDTH) / span,
      );
      return {
        momentsById: byId,
        momentsByDay: byDay,
        windowIndexByDay: indexByDay,
        windowX: xCoords,
      };
    }, [timeline]);
  const selectedMoment = momentId ? momentsById.get(momentId) : undefined;
  const currentMoments =
    (window ? momentsByDay.get(window.to) : undefined) ?? EMPTY_MOMENTS;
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
  const valueFormatter =
    timeline.metric === 'events' ? integerFormatter : oneDecimalFormatter;
  const shownWindows = timeline.windows;
  const cursorX = windowX[playback.index] ?? CHART_WIDTH / 2;
  const seriesGeometry = useMemo<SeriesGeometry>(() => {
    if (!analysisOpen) return new Map();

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
            x: windowX[windowIndex] ?? CHART_WIDTH / 2,
            y: rankY(rank.rank),
          });
        });
        flushRun();

        return [item.key, { d: segments.join(' '), points }] as const;
      }),
    );
  }, [analysisOpen, timeline, featured, windowX]);

  const seek = playback.seek;
  const handleSelectMoment = useCallback(
    (moment: FavoriteMoment) => {
      setMomentId(moment.id);
      const index = windowIndexByDay.get(moment.day);
      if (index !== undefined) seek(index);
    },
    [windowIndexByDay, seek],
  );
  const timezone = useMemo(
    () => new URLSearchParams(query).get('timezone') || 'UTC',
    [query],
  );
  const detailTarget = useMemo(
    () =>
      detail
        ? {
            kind: timeline.kind,
            item: {
              key: detail.key,
              name: detail.name,
              artist: timeline.kind === 'artist' ? detail.name : '',
            },
          }
        : null,
    [detail, timeline.kind],
  );
  const handleCloseDetail = useCallback(() => setDetail(null), []);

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
                  {headingDateFormatter.format(
                    new Date(`${window.to}T12:00:00Z`),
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
                const value = stageValue(current);
                const formattedValue = valueFormatter.format(value);
                return (
                  <button
                    key={item.key}
                    className={`favorites-racer${current.rank === 1 ? ' is-leading' : ''}`}
                    aria-hidden={place < 0}
                    tabIndex={place < 0 ? -1 : 0}
                    aria-label={`${current.name}, rank ${current.rank}, ${formattedValue} ${unit}. Open details`}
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
                          {formattedValue}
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
                            transform: `scaleX(${value / stageMaximum})`,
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
                  {integerFormatter.format(window.events)} events over{' '}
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
                    <FavoriteRankChartLayers
                      featured={featured}
                      seriesGeometry={seriesGeometry}
                      firstDay={shownWindows[0]?.to}
                      lastDay={shownWindows.at(-1)?.to}
                    />
                    <line
                      x1={cursorX}
                      x2={cursorX}
                      y1={0}
                      y2={CHART_HEIGHT}
                      className="story-cursor"
                    />
                  </svg>
                </div>
                <p className="story-scroll-hint">
                  Scroll the rank chart sideways. Names and current values are
                  also listed below.
                </p>
                <FavoriteLegend featured={featured} />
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
                            {oneDecimalFormatter.format(stageValue(item))}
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
                      <FavoriteMomentsList
                        moments={timeline.moments}
                        selectedMomentId={momentId}
                        onSelectMoment={handleSelectMoment}
                      />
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
        detail={detailTarget}
        query={query}
        timezone={timezone}
        onClose={handleCloseDetail}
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
