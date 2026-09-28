import { useState } from 'react';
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
}: {
  query: string;
  active: boolean;
}) {
  const result = useQuery({
    queryKey: ['listening-stories', query],
    queryFn: () => api<StoryData>('/api/listening-stories?' + query),
    enabled: active,
  });
  if (!active) return null;
  if (result.error) return <p role="alert">{result.error.message}</p>;
  if (!result.data) return <p role="status">Reading your listening stories…</p>;
  return (
    <StoryWorkspace
      key={`${query}:${result.data.revision}`}
      data={result.data}
      query={query}
    />
  );
}

function StoryWorkspace({ data, query }: { data: StoryData; query: string }) {
  const [metric, setMetric] = useState<Metric>('share');
  const [selectedArtist, setSelectedArtist] = useState('');
  const [selectedGenre, setSelectedGenre] = useState('');
  const [turnId, setTurnId] = useState('');
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(Math.max(0, data.months.length - 1));
  const months = data.months.slice(from, to + 1);
  const { attachRef, ...playback } = useStoryPlayback({
    count: months.length,
    datasetKey: `${data.revision}:${from}:${to}:${metric}`,
    durationMs: 18000,
  });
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
    const index = months.findIndex((month) => month.month === item.month);
    if (index >= 0) playback.seek(index);
  }
  return (
    <div ref={attachRef} className="listening-stories">
      <section className="panel story-panel story-timeline">
        <div className="section-heading">
          <div>
            <h2>Your listening eras</h2>
            <p>
              One calendar connects artist shares, genre tags, sourced countries
              and the evidence behind changes.
            </p>
          </div>
          <MotionPreference />
        </div>
        <div className="story-fields">
          <label>
            From month
            <select
              value={from}
              onChange={(event) => {
                const value = Number(event.target.value);
                setFrom(value);
                setTurnId('');
                setTo(Math.max(value, to));
              }}
            >
              {data.months.map((item, i) => (
                <option value={i} key={item.month}>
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
                setTo(value);
                setTurnId('');
                setFrom(Math.min(value, from));
              }}
            >
              {data.months.map((item, i) => (
                <option value={i} key={item.month}>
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
        </div>
        <StoryControls
          playback={{ ...playback, seek: seekMonth }}
          label="Shared era timeline"
          valueLabel={month?.month || 'No recorded months'}
        />
        {month && (
          <div className="story-stats">
            <span>
              <strong>{month.month}</strong> Selected calendar month
            </span>
            <span>
              <strong>{month.events.toLocaleString()}</strong> Recorded events ·{' '}
              {month.active_days} days
            </span>
            <span>
              <strong>
                {month.events
                  ? percent(month.measured_events / month.events)
                  : 'Unknown'}
              </strong>{' '}
              Events with measured duration
            </span>
            <span>
              <strong>
                {month.supported ? 'Supported sample' : 'Limited evidence'}
              </strong>
              {month.partial
                ? 'Boundary month may be partial'
                : 'Archive completeness unknown'}
            </span>
          </div>
        )}
        <div className="story-era-markers" aria-label="Observed turning points">
          {data.turning_points
            .filter((item) =>
              months.some((month) => month.month === item.month),
            )
            .map((item) => (
              <button
                key={item.id}
                aria-pressed={turn?.id === item.id}
                onClick={() => selectTurn(item)}
              >
                {item.month} ·{' '}
                {data.era_names.find((name) => name.month === item.month)
                  ?.name ||
                  [...item.after]
                    .filter((value) => value.key !== 'other')
                    .sort((a, b) => b.share - a.share)[0]?.name ||
                  'Listening change'}{' '}
                ·{' '}
                {item.persistence === 'sustained shift'
                  ? 'Sustained shift'
                  : 'Tentative transition'}
              </button>
            ))}
        </div>
        {data.truncated && (
          <p className="story-callout">
            This response is bounded. The most recent supported timeline is
            shown.
          </p>
        )}
        {!data.months.length && (
          <p>No counted listening events match these filters.</p>
        )}
        <details>
          <summary>Evidence, classification and coverage rules</summary>
          <p>
            Metadata snapshot {data.revision}; genre mapping{' '}
            {data.mapping_revision}. Historical listening is classified using
            today’s fixed catalog snapshot. Updated tags are not historical
            changes in provider labels.
          </p>
          <ul>
            {data.rules.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
          <p>
            Unknown duration is excluded from measured hours, never treated as
            measured zero. Empty months are gaps; archive completeness is
            unknown.
          </p>
        </details>
      </section>
      <section className="panel story-panel">
        <h2>Musical eras · artist landscape</h2>
        <p>
          What share of your recorded listening did each artist occupy? The same
          leading identities remain visible across the selected archive, with an
          explicit Other band.
        </p>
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
      </section>
      <section className="panel story-panel">
        <h2>Genre landscape</h2>
        <p>
          Artist tags describe this view, not the genre of every song. Each
          artist contribution is divided across distinct tags; unresolved
          contributions remain Unknown.
        </p>
        <p>
          {month?.month || 'No selected month'}:{' '}
          {percent(month?.genre_coverage || 0)} classified event contributions.
          Ranked tags use the same metadata snapshot as every month.
        </p>
        <Landscape
          series={data.genre_categories}
          points={points('genres')}
          index={playback.index}
          selected={selectedGenre}
          onSelect={setSelectedGenre}
          onSeek={seekMonth}
          unit={unit}
        />
        <PeriodRanking
          values={month?.genres || []}
          metric={metric}
          title={`${month?.month || 'Selected month'} · genres`}
          onSelect={setSelectedGenre}
        />
        {selectedGenre && (
          <div className="story-callout">
            <h3>
              Artists contributing to{' '}
              {data.genre_categories.find((item) => item.key === selectedGenre)
                ?.name || selectedGenre}
            </h3>
            <p>
              Fractional event allocations in {month?.month}; each event’s
              supported artist tags share its weight.
            </p>
            <ul>
              {(month?.genre_artists[selectedGenre] || []).map((item) => (
                <li key={item.key}>
                  {item.name} ·{' '}
                  {item.events.toLocaleString(undefined, {
                    maximumFractionDigits: 1,
                  })}{' '}
                  allocated events
                </li>
              ))}
            </ul>
            {!month?.genre_artists[selectedGenre]?.length && (
              <p>
                No classified artist contribution for this band in the selected
                month.
              </p>
            )}
          </div>
        )}
      </section>
      <section className="panel story-panel">
        <h2>Turning points · did it stick?</h2>
        <p>
          Estimated onset windows compare observed distributions with a previous
          three-month baseline. Distances describe differences in recorded
          listening; they are not probabilities or explanations of why tastes
          changed.
        </p>
        {data.turning_points.length ? (
          <>
            <label>
              Inspect a transition
              <select
                value={turn?.id || ''}
                onChange={(event) => {
                  const item = data.turning_points.find(
                    (item) => item.id === event.target.value,
                  );
                  if (item) selectTurn(item);
                }}
              >
                <option value="">Select an observed turning point</option>
                {data.turning_points
                  .filter((item) =>
                    months.some((month) => month.month === item.month),
                  )
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.month} · {item.persistence}
                    </option>
                  ))}
              </select>
            </label>
            {turn ? (
              <>
                <EraName
                  key={`name:${turn.id}`}
                  month={turn.month}
                  initial={
                    data.era_names.find((name) => name.month === turn.month)
                      ?.name || ''
                  }
                />
                <TurningEvidence key={turn.id} turn={turn} />
              </>
            ) : (
              <p>
                Select a marker on the era timeline to inspect its before/after
                evidence.
              </p>
            )}
          </>
        ) : (
          <p>
            No supported turning points in this selection. More observed months
            and distinct listening days may be needed.
          </p>
        )}
      </section>
      <Origins data={data} month={month} query={query} />
      <Favorites timelines={data.favorites} query={query} />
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
      client.invalidateQueries({ queryKey: ['listening-stories'] }),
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

function TurningEvidence({ turn }: { turn: TurningPoint }) {
  const { attachRef, ...playback } = useStoryPlayback({
    count: turn.checkpoints.length,
    datasetKey: turn.id,
    durationMs: 12000,
  });
  const shown = turn.checkpoints[playback.index];
  return (
    <article ref={attachRef} className="story-evidence">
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
    </article>
  );
}
