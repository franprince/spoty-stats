import { useEffect, useRef, useState } from 'react';
import { QueryFeedback } from './QueryFeedback';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import type {
  ListeningStories as StoryData,
  StoryValue,
  TurningPoint,
} from '../shared/listening-stories';
import { useStoryPlayback } from './motion/useStoryPlayback';
import { StoryControls, MotionPreference } from './motion/StoryControls';
import { Landscape } from './listening-stories/Landscape';
import { Favorites } from './listening-stories/Favorites';
import { Origins } from './listening-stories/Origins';
import { MonthStage } from './listening-stories/MonthStage';
import { StoryArtwork } from './listening-stories/StoryArtwork';
import './listening-stories.css';

type Metric = 'events' | 'share' | 'hours';
const percent = (value: number) => `${(value * 100).toFixed(1)}%`;
const valueOf = (item: StoryValue, metric: Metric) =>
  metric === 'events'
    ? item.events
    : metric === 'share'
      ? item.share * 100
      : item.measured_ms / 3600000;

export function ListeningStories({
  query,
  active,
  initialMonth,
}: {
  query: string;
  active: boolean;
  initialMonth?: string;
}) {
  const result = useQuery({
    queryKey: ['listening-stories', query],
    queryFn: () => api<StoryData>('/api/listening-stories?' + query),
    enabled: active,
  });
  if (!active) return null;
  return (
    <>
      <QueryFeedback
        query={result}
        label="Reading your listening stories…"
        layout="story"
      />
      {result.data && (
        <StoryWorkspace
          key={query}
          data={result.data}
          query={query}
          initialMonth={initialMonth}
        />
      )}
    </>
  );
}

function StoryWorkspace({
  data,
  query,
  initialMonth,
}: {
  data: StoryData;
  query: string;
  initialMonth?: string;
}) {
  const [metric, setMetric] = useState<Metric>('share');
  const [selectedArtist, setSelectedArtist] = useState('');
  const [selectedGenre, setSelectedGenre] = useState('');
  const [turnId, setTurnId] = useState('');
  const [fromMonth, setFromMonth] = useState('');
  const [throughMonth, setThroughMonth] = useState('');
  const from = Math.max(
    0,
    data.months.findIndex((month) => month.month === fromMonth),
  );
  const to = Math.max(
    from,
    throughMonth
      ? Math.max(
          0,
          data.months.findIndex((month) => month.month === throughMonth),
        )
      : data.months.length - 1,
  );
  const months = data.months.slice(from, to + 1);
  const { attachRef, ...playback } = useStoryPlayback({
    count: months.length,
    datasetKey: `${query}:${fromMonth}:${throughMonth}:${months[0]?.month}:${metric}`,
    preservePositionOnResize: true,
    durationMs: Math.max(18000, months.length * 650),
  });
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || !initialMonth) return;
    seeded.current = true;
    const index = months.findIndex((m) => m.month === initialMonth);
    if (index >= 0) playback.seek(index);
  }, [initialMonth, months, playback]);
  const month = months[playback.index];
  const turn =
    data.turning_points.find(
      (item) => item.id === turnId && item.month === month?.month,
    ) || data.turning_points.find((item) => item.month === month?.month);
  const unit =
    metric === 'share'
      ? '% of recorded events'
      : metric === 'hours'
        ? 'measured hours'
        : 'recorded events';
  const points = (kind: 'artists' | 'genres') =>
    months.map((item) => ({
      month: item.month,
      missing: !item.events,
      values: Object.fromEntries(
        item[kind].map((value) => [value.key, valueOf(value, metric)]),
      ),
    }));
  function seekMonth(index: number) {
    setTurnId('');
    playback.seek(index);
  }
  function selectTurn(item: TurningPoint) {
    setTurnId(item.id);
    const index = months.findIndex((value) => value.month === item.month);
    if (index >= 0) playback.seek(index);
  }
  const visibleTurns = data.turning_points.filter((item) =>
    months.some((value) => value.month === item.month),
  );
  const selectedGenreArtists = month?.genre_artists[selectedGenre] || [];
  return (
    <div
      ref={attachRef}
      className={`listening-stories visual-stories${playback.reducedMotion ? ' motion-off' : ''}`}
    >
      <section className="panel story-panel story-premiere">
        <div className="story-premiere-heading">
          <div>
            <span className="story-eyebrow">YOUR MUSIC, MONTH BY MONTH</span>
            <h2>
              Your soundtrack.
              <br />
              <em>Always changing.</em>
            </h2>
          </div>
          <div className="story-premiere-date">
            <strong>
              {month
                ? new Date(`${month.month}-15T12:00:00Z`).toLocaleDateString(
                    undefined,
                    { month: 'long', year: 'numeric', timeZone: 'UTC' },
                  )
                : 'Your archive'}
            </strong>
            <span>
              {month
                ? `${month.events.toLocaleString()} recorded events`
                : 'Add listening history to begin'}
            </span>
          </div>
        </div>
        <div className="story-premiere-player">
          <StoryControls
            playback={{ ...playback, seek: seekMonth }}
            label="Shared era timeline"
            valueLabel={month?.month || 'No recorded months'}
          />
        </div>
        <MonthStage
          month={month}
          months={months}
          media={data.media}
          reducedMotion={playback.reducedMotion}
          query={query}
        />
        <details className="story-fine-print">
          <summary>Date range, measures & recording details</summary>
          <div className="story-fields">
            <label>
              From month
              <select
                value={from}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  setFromMonth(data.months[value].month);
                  if (value > to) setThroughMonth(data.months[value].month);
                  setTurnId('');
                }}
              >
                {data.months.map((item, index) => (
                  <option key={item.month} value={index}>
                    {item.month}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Through month
              <select
                value={to}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  setThroughMonth(data.months[value].month);
                  if (value < from) setFromMonth(data.months[value].month);
                  setTurnId('');
                }}
              >
                {data.months.map((item, index) => (
                  <option key={item.month} value={index}>
                    {item.month}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Landscape measure
              <select
                value={metric}
                onChange={(event) => setMetric(event.target.value as Metric)}
              >
                <option value="share">Recorded event share</option>
                <option value="events">Recorded events</option>
                <option value="hours">Measured listening hours</option>
              </select>
            </label>
            <MotionPreference />
          </div>
          <p>
            {month
              ? `${month.active_days} recorded days · ${percent(month.events ? month.measured_events / month.events : 0)} of events have measured duration. ${month.partial ? 'Boundary month may be partial.' : 'Archive completeness is unknown.'}`
              : 'No counted listening events match these filters.'}{' '}
            The artwork stage uses event share. Missing months remain gaps.
          </p>
          {data.truncated && (
            <p>The report shows the most recent 240 calendar months.</p>
          )}
          <details>
            <summary>How these stories are calculated</summary>
            <p>
              Metadata snapshot {data.revision}; genre mapping{' '}
              {data.mapping_revision}. Saved tags classify the whole archive
              consistently; they do not reconstruct historical provider labels.
            </p>
            <ul>
              {data.rules.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
            <p>
              Unknown durations are excluded from measured hours. First recorded
              means first in the eligible archive, never first ever.
            </p>
          </details>
        </details>
      </section>
      <Favorites timelines={data.favorites} media={data.media} query={query} />
      <section className="panel story-panel story-genre-room">
        <div className="story-section-title">
          <div>
            <span className="story-eyebrow">
              THE COLOURS OF YOUR SOUNDTRACK
            </span>
            <h2>Genre landscape</h2>
          </div>
          <span>
            {month?.month || 'No selected month'} ·{' '}
            {percent(month?.genre_coverage || 0)} tagged
          </span>
        </div>
        <div className="genre-art-cards">
          {[...(month?.genres || [])]
            .filter((item) => !['other', 'unknown'].includes(item.key))
            .sort((a, b) => b.share - a.share)
            .slice(0, 3)
            .map((genre) => {
              const contributors = month?.genre_artists[genre.key] || [];
              return (
                <button
                  key={genre.key}
                  aria-pressed={selectedGenre === genre.key}
                  onClick={() =>
                    setSelectedGenre(
                      selectedGenre === genre.key ? '' : genre.key,
                    )
                  }
                >
                  <div className="genre-art-collage">
                    {contributors.slice(0, 3).map((artist) => (
                      <StoryArtwork
                        key={artist.key}
                        media={data.media?.[`artist:${artist.key}`]}
                        name={artist.name}
                        identity={artist.key}
                      />
                    ))}
                  </div>
                  <span className="genre-art-caption">
                    <strong>{genre.name}</strong>
                    <span>{percent(genre.share)}</span>
                  </span>
                </button>
              );
            })}
        </div>
        <Landscape
          series={data.genre_categories}
          points={points('genres')}
          index={playback.index}
          selected={selectedGenre}
          onSelect={setSelectedGenre}
          onSeek={seekMonth}
          unit={unit}
        />
        {selectedGenre && (
          <div className="genre-contributor-chips">
            {selectedGenreArtists.map((item) => (
              <span key={item.key}>
                <StoryArtwork
                  media={data.media?.[`artist:${item.key}`]}
                  name={item.name}
                  identity={item.key}
                />
                <span>
                  <strong>{item.name}</strong>
                  <small>
                    {item.events.toLocaleString(undefined, {
                      maximumFractionDigits: 1,
                    })}{' '}
                    allocated events
                  </small>
                </span>
              </span>
            ))}
          </div>
        )}
        <details>
          <summary>Genre ranks & attribution</summary>
          <p>
            Artist tags describe this view, not every individual song.
            Contributions divide across supported identities and distinct tags;
            Unknown stays visible.
          </p>
          <PeriodRanking
            values={month?.genres || []}
            metric={metric}
            title={`${month?.month || 'Selected month'} · genres`}
            onSelect={setSelectedGenre}
          />
        </details>
      </section>
      <section className="panel story-panel story-turning-room">
        <div className="story-section-title">
          <div>
            <span className="story-eyebrow">WHEN THE SOUNDTRACK CHANGED</span>
            <h2>A different kind of repeat.</h2>
          </div>
          <span>Turning points & what followed</span>
        </div>
        <div className="turning-art-cards">
          {visibleTurns.map((item) => {
            const rising = [...item.contributors]
              .sort((a, b) => b.change - a.change)
              .find((value) => value.change > 0 && value.key !== 'other');
            return (
              <button
                key={item.id}
                aria-pressed={turn?.id === item.id}
                onClick={() => selectTurn(item)}
              >
                <StoryArtwork
                  media={
                    rising ? data.media?.[`artist:${rising.key}`] : undefined
                  }
                  name={rising?.name || 'Listening change'}
                  identity={rising?.key}
                />
                <span>
                  <small>{item.month}</small>
                  <strong>
                    {data.era_names.find((name) => name.month === item.month)
                      ?.name ||
                      rising?.name ||
                      'A new direction'}
                  </strong>
                  <em>{item.persistence}</em>
                </span>
              </button>
            );
          })}
        </div>
        {!visibleTurns.length && (
          <p>No supported turning points in this date range yet.</p>
        )}
        {turn && (
          <>
            <div className="turning-moment">
              <span>
                {turn.kind} observed change · {turn.month}
              </span>
              <strong>{turn.persistence}</strong>
            </div>
            <TurningEvidence key={turn.id} turn={turn} media={data.media} />
            <details>
              <summary>Name this era</summary>
              <EraName
                key={`name:${turn.id}`}
                month={turn.month}
                initial={
                  data.era_names.find((name) => name.month === turn.month)
                    ?.name || ''
                }
              />
            </details>
          </>
        )}
      </section>
      <details className="panel story-panel story-secondary">
        <summary>
          <span>Musical eras</span>
          <small>Artist-share landscape & monthly values</small>
        </summary>
        <Landscape
          series={data.artist_categories}
          points={points('artists')}
          index={playback.index}
          selected={selectedArtist}
          onSelect={setSelectedArtist}
          onSeek={seekMonth}
          unit={unit}
        />
        <PeriodRanking
          values={month?.artists || []}
          metric={metric}
          title={`${month?.month || 'Selected month'} · artists`}
          onSelect={setSelectedArtist}
        />
      </details>
      <details className="story-secondary story-world-details">
        <summary>
          <span>Your music around the world</span>
          <small>Sourced artist geography, country ranks & corrections</small>
        </summary>
        <Origins data={data} month={month} query={query} />
      </details>
    </div>
  );
}

function PeriodRanking({
  values,
  metric,
  title,
  onSelect,
}: {
  values: StoryValue[];
  metric: Metric;
  title: string;
  onSelect: (key: string) => void;
}) {
  return (
    <div className="story-period-ranking">
      <h3>{title}</h3>
      <ol>
        {[...values]
          .sort((a, b) => valueOf(b, metric) - valueOf(a, metric))
          .map((item) => (
            <li key={item.key}>
              <button onClick={() => onSelect(item.key)}>{item.name}</button>
              <strong>
                {valueOf(item, metric).toLocaleString(undefined, {
                  maximumFractionDigits: 1,
                })}
                {metric === 'share' ? '%' : metric === 'hours' ? ' h' : ''}
              </strong>
            </li>
          ))}
      </ol>
    </div>
  );
}

function EraName({ month, initial }: { month: string; initial: string }) {
  const [name, setName] = useState(initial);
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: () =>
      api('/api/listening-era-names', {
        method: name.trim() ? 'POST' : 'DELETE',
        body: JSON.stringify({ month, name: name.trim() }),
      }),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ['listening-stories'] }),
        // Home lists era names from their own small request.
        client.invalidateQueries({ queryKey: ['era-names'] }),
      ]),
  });
  return (
    <form
      className="story-fields"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <label>
        Your name for this observed era
        <input
          maxLength={100}
          value={name}
          placeholder="Optional personal title"
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <button disabled={save.isPending}>Save era name</button>
      {save.error && <p role="alert">{save.error.message}</p>}
      {save.isSuccess && <span role="status">Era name saved.</span>}
    </form>
  );
}

function TurningEvidence({
  turn,
  media,
}: {
  turn: TurningPoint;
  media?: StoryData['media'];
}) {
  const { attachRef, ...playback } = useStoryPlayback({
    count: turn.checkpoints.length,
    datasetKey: turn.id,
    durationMs: 12000,
  });
  const shown = turn.checkpoints[playback.index];
  return (
    <article ref={attachRef} className="story-evidence">
      <div className="turning-share-cards">
        {turn.contributors
          .filter((item) => item.key !== 'other')
          .slice(0, 4)
          .map((item) => (
            <article key={item.key}>
              <StoryArtwork
                media={media?.[`artist:${item.key}`]}
                name={item.name}
                identity={item.key}
              />
              <div>
                <strong>{item.name}</strong>
                <span>
                  {percent(item.before)} → {percent(item.after)}
                </span>
                <div className="turning-share-track">
                  <i style={{ width: `${item.before * 100}%` }} />
                  <b style={{ width: `${item.after * 100}%` }} />
                </div>
              </div>
            </article>
          ))}
      </div>
      <details>
        <summary>Before / after evidence & persistence checkpoints</summary>
        <div className="story-callout">
          <strong>{turn.persistence}</strong>
          <p>
            Estimated {turn.kind} onset: {turn.onset_from} → {turn.onset_to}.
            First supporting observed period: {turn.month}.
          </p>
          <p>{turn.interpretation}</p>
          <p>
            Artist distribution distance: {percent(turn.distance)}. Genre
            distance:{' '}
            {turn.genre_distance === null
              ? 'Insufficient comparable tagging coverage'
              : percent(turn.genre_distance)}
            .
          </p>
          {turn.sustained_through && (
            <p>
              Supported through {turn.sustained_through}; future persistence is
              unknown.
            </p>
          )}
        </div>
        <h3>What replaced what?</h3>
        <div className="story-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Artist</th>
                <th>Before share</th>
                <th>After share</th>
                <th>Change (points)</th>
              </tr>
            </thead>
            <tbody>
              {turn.contributors.map((item) => (
                <tr key={item.key}>
                  <th>{item.name}</th>
                  <td>{percent(item.before)}</td>
                  <td>{percent(item.after)}</td>
                  <td>
                    {item.change > 0 ? '+' : ''}
                    {(item.change * 100).toFixed(1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!!turn.genre_before.length && (
          <>
            <h3>Genre shares before and after</h3>
            <div className="story-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Genre</th>
                    <th>Before</th>
                    <th>After</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ...new Set(
                      [...turn.genre_before, ...turn.genre_after].map(
                        (item) => item.key,
                      ),
                    ),
                  ].map((key) => {
                    const before = turn.genre_before.find(
                      (item) => item.key === key,
                    );
                    const after = turn.genre_after.find(
                      (item) => item.key === key,
                    );
                    return (
                      <tr key={key}>
                        <th>{before?.name || after?.name}</th>
                        <td>{percent(before?.share || 0)}</td>
                        <td>{percent(after?.share || 0)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
        <h3>Following the change</h3>
        <StoryControls
          playback={playback}
          label="Persistence checkpoints"
          valueLabel={
            shown
              ? `${shown.month} · ${shown.months_after} months after`
              : 'No later checkpoint'
          }
        />
        <p>
          Fixed 0–100% distance scale. Lower distance means more similar
          distributions. Missing or sparse periods break the evidence.
        </p>
        <div className="story-checkpoints">
          {turn.checkpoints.map((point, index) => (
            <button
              key={point.months_after}
              aria-pressed={index === playback.index}
              onClick={() => playback.seek(index)}
            >
              <strong>
                +{point.months_after} months · {point.month}
              </strong>
              {point.supported &&
              point.distance_from_before !== null &&
              point.distance_from_after !== null ? (
                <>
                  <span>
                    From old baseline: {percent(point.distance_from_before)}
                  </span>
                  <meter min={0} max={1} value={point.distance_from_before} />
                  <span>
                    From initial change: {percent(point.distance_from_after)}
                  </span>
                  <meter min={0} max={1} value={point.distance_from_after} />
                </>
              ) : (
                <span>Not enough comparable observations</span>
              )}
            </button>
          ))}
        </div>
      </details>
    </article>
  );
}
