import { useMemo, useState } from 'react';
import type {
  FavoriteTimeline,
  FavoriteRank,
} from '../../shared/listening-stories';
import { identityColor } from '../motion/identityColor';
import { useStoryPlayback } from '../motion/useStoryPlayback';
import { StoryControls } from '../motion/StoryControls';
import { EntityDetails } from '../EntityDetails';

export function Favorites({
  timelines,
  query,
}: {
  timelines: FavoriteTimeline[];
  query: string;
}) {
  const [kind, setKind] = useState<'artist' | 'track'>('artist');
  const [metric, setMetric] = useState<'events' | 'hours'>('events');
  const timeline = timelines.find(
    (item) => item.kind === kind && item.metric === metric,
  );
  return (
    <section className="panel story-panel">
      <h2>New favorites & changing loyalties</h2>
      <p>
        “Favorite” means a leading recorded listening value. Weekly checkpoints
        compare rolling 28-day windows; overlapping windows are not independent
        evidence of persistence.
      </p>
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
      {timeline && (
        <FavoriteStory
          key={`${query}:${kind}:${metric}`}
          timeline={timeline}
          query={query}
        />
      )}
    </section>
  );
}

function FavoriteStory({
  timeline,
  query,
}: {
  timeline: FavoriteTimeline;
  query: string;
}) {
  const { attachRef, ...playback } = useStoryPlayback({
    count: timeline.windows.length,
    datasetKey: `${query}:${timeline.kind}:${timeline.metric}`,
    durationMs: 18000,
  });
  const [detail, setDetail] = useState<FavoriteRank | null>(null);
  const [momentId, setMomentId] = useState('');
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
  }, [timeline]);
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
  const paths = useMemo(() => {
    const first = Date.parse(timeline.windows[0]?.to || '1970-01-01');
    const last = Date.parse(timeline.windows.at(-1)?.to || '1970-01-01');
    return new Map(
      featured.map((item) => {
        let connected = false;
        const path = timeline.windows
          .map((period) => {
            const rank = period.ranks.find((value) => value.key === item.key);
            if (!period.supported || !rank || rank.rank > 10) {
              connected = false;
              return '';
            }
            const command = connected ? 'L' : 'M';
            connected = true;
            return `${command}${last === first ? 360 : ((Date.parse(period.to) - first) * 720) / (last - first)},${(rank.rank - 1) * 20}`;
          })
          .join(' ');
        return [item.key, path];
      }),
    );
  }, [timeline, featured]);

  return (
    <article ref={attachRef}>
      {!window ? (
        <p>No ranking windows in this selection.</p>
      ) : (
        <>
          <StoryControls
            playback={playback}
            label="Favorite timeline"
            valueLabel={`${window.from} → ${window.to}`}
          />
          <p>
            {window.events.toLocaleString()} events over {window.active_days}{' '}
            recorded days.{' '}
            {window.supported
              ? 'Adequately observed ranking window.'
              : 'Sparse window: milestone conclusions withheld.'}{' '}
            Tied values retain shared ranks.{' '}
            {window.events
              ? ((100 * window.measured_events) / window.events).toFixed(1)
              : '0'}
            % of events have measured duration; unknown duration is excluded
            from hours. The chart follows up to 12 identities most often in the
            top three; the table shows this checkpoint’s full displayed ranks.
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
                return (
                  <path
                    key={item.key}
                    d={paths.get(item.key)}
                    fill="none"
                    stroke={identityColor(item.key)}
                    strokeWidth={2}
                  >
                    <title>{item.name}</title>
                  </path>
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
            Scroll the rank chart sideways. Names and current values are also
            listed below.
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
                    {timeline.metric === 'events' ? 'Events' : 'Measured hours'}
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
                      ).toLocaleString(undefined, { maximumFractionDigits: 1 })}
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
          <details>
            <summary>
              Supported favorite moments ({timeline.moments.length})
            </summary>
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
                  {momentNames(selectedMoment.keys)} · {selectedMoment.type}
                </strong>
                <p>{selectedMoment.evidence}</p>
                <p>{selectedMoment.follow_up}</p>
                <p>
                  Previous leaders:{' '}
                  {selectedMoment.previous_leaders
                    .map(
                      (key) =>
                        timeline.windows
                          .flatMap((item) => item.ranks)
                          .find((item) => item.key === key)?.name || key,
                    )
                    .join(', ') || 'None supported'}
                  .
                </p>
              </div>
            )}
          </details>
        </>
      )}
      {detail && (
        <EntityDetails
          kind={timeline.kind}
          item={{
            key: detail.key,
            name: detail.name,
            artist: timeline.kind === 'artist' ? detail.name : '',
            uri: null,
            count: detail.events,
            measured_ms: detail.measured_ms,
            measured_events: 0,
            first_observed: detail.first_recorded,
          }}
          query={query}
          timezone={new URLSearchParams(query).get('timezone') || 'UTC'}
          close={() => setDetail(null)}
        />
      )}
    </article>
  );
}
