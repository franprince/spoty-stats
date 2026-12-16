import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { QueryFeedback } from './QueryFeedback';
import { EmptyArchiveState } from './ui';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import type {
  ListeningStories as StoryData,
  StoryMonth,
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

import { EraName } from './listening-stories/EraName';
import { TurningEvidence } from './listening-stories/TurningEvidence';
import {
  type Metric,
  percent,
  valueOf,
} from './listening-stories/story-values';
export function ListeningStories({
  query,
  active,
  initialMonth,
  archiveEmpty,
  onOpenImport,
}: {
  query: string;
  active: boolean;
  initialMonth?: string;
  archiveEmpty?: boolean;
  onOpenImport?: () => void;
}) {
  const result = useQuery({
    queryKey: ['listening-stories', query],
    queryFn: () => api<StoryData>('/api/listening-stories?' + query),
    enabled: active,
  });
  if (!active) return null;
  if (archiveEmpty && !result.data?.months.length) {
    return (
      <EmptyArchiveState
        variant="compact"
        title="Your archive is empty"
        description="Import your Spotify listening history to watch your monthly soundtrack, genre landscape, and turning points unfold."
        onImport={onOpenImport}
      />
    );
  }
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

const MonthSelect = memo(function MonthSelect({
  label,
  value,
  months,
  onChange,
}: {
  label: string;
  value: number;
  months: StoryMonth[];
  onChange: (value: number) => void;
}) {
  return (
    <label>
      {label}
      <select
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      >
        {months.map((item, index) => (
          <option key={item.month} value={index}>
            {item.month}
          </option>
        ))}
      </select>
    </label>
  );
});

function buildLandscapePoints(
  months: StoryMonth[],
  kind: 'artists' | 'genres',
  metric: Metric,
) {
  return months.map((item) => ({
    month: item.month,
    missing: !item.events,
    values: Object.fromEntries(
      item[kind].map((value) => [value.key, valueOf(value, metric)]),
    ),
  }));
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
  const months = useMemo(
    () => data.months.slice(from, to + 1),
    [data.months, from, to],
  );
  const { attachRef, ...playback } = useStoryPlayback({
    count: months.length,
    datasetKey: `${query}:${fromMonth}:${throughMonth}:${months[0]?.month}:${metric}`,
    preservePositionOnResize: true,
    durationMs: Math.max(18000, months.length * 650),
  });
  const { seek } = playback;
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || !initialMonth) return;
    seeded.current = true;
    const index = months.findIndex((m) => m.month === initialMonth);
    if (index >= 0) seek(index);
  }, [initialMonth, months, seek]);
  const month = months[playback.index];
  const turn =
    data.turning_points.find(
      (item) => item.id === turnId && item.month === month?.month,
    ) || data.turning_points.find((item) => item.month === month?.month);
  const unit =
    metric === 'share'
      ? '% of listens'
      : metric === 'hours'
        ? 'hours listened'
        : 'listens';
  const genrePoints = useMemo(
    () => buildLandscapePoints(months, 'genres', metric),
    [months, metric],
  );
  const artistPoints = useMemo(
    () => buildLandscapePoints(months, 'artists', metric),
    [months, metric],
  );
  const seekMonth = useCallback(
    (index: number) => {
      setTurnId('');
      seek(index);
    },
    [seek],
  );
  function selectTurn(item: TurningPoint) {
    setTurnId(item.id);
    const index = months.findIndex((value) => value.month === item.month);
    if (index >= 0) seek(index);
  }
  const visibleTurns = useMemo(() => {
    const visibleMonths = new Set(months.map((value) => value.month));
    return data.turning_points
      .filter((item) => visibleMonths.has(item.month))
      .map((item) => ({
        item,
        rising: [...item.contributors]
          .sort((a, b) => b.change - a.change)
          .find((value) => value.change > 0 && value.key !== 'other'),
      }));
  }, [data.turning_points, months]);
  const eraNameByMonth = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of data.era_names) {
      if (!map.has(entry.month)) map.set(entry.month, entry.name);
    }
    return map;
  }, [data.era_names]);
  const handleFromMonthChange = useCallback(
    (value: number) => {
      const nextMonth = data.months[value].month;
      setFromMonth(nextMonth);
      if (value > to) setThroughMonth(nextMonth);
      setTurnId('');
    },
    [data.months, to],
  );
  const handleThroughMonthChange = useCallback(
    (value: number) => {
      const nextMonth = data.months[value].month;
      setThroughMonth(nextMonth);
      if (value < from) setFromMonth(nextMonth);
      setTurnId('');
    },
    [data.months, from],
  );
  const selectedGenreArtists = month?.genre_artists[selectedGenre] || [];
  return (
    <div
      ref={attachRef}
      className={`listening-stories visual-stories${playback.reducedMotion ? ' motion-off' : ''}`}
    >
      <section className="panel story-panel story-premiere">
        <div className="story-premiere-heading">
          <h2>Your soundtrack by month</h2>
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
                ? `${month.events.toLocaleString()} listens`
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
            <MonthSelect
              label="From month"
              value={from}
              months={data.months}
              onChange={handleFromMonthChange}
            />
            <MonthSelect
              label="Through month"
              value={to}
              months={data.months}
              onChange={handleThroughMonthChange}
            />
            <label>
              Landscape measure
              <select
                value={metric}
                onChange={(event) => setMetric(event.target.value as Metric)}
              >
                <option value="share">Share of listens</option>
                <option value="events">Listens</option>
                <option value="hours">Hours listened</option>
              </select>
            </label>
            <MotionPreference />
          </div>
          <p>
            {month
              ? `${month.active_days} active days · ${percent(month.events ? month.measured_events / month.events : 0)} of listens have recorded duration. ${month.partial ? 'This boundary month may be partial.' : 'Full history completeness is unknown.'}`
              : 'No listens match these filters.'}{' '}
            The artwork stage uses share of listens. Missing months remain gaps.
          </p>
          {data.truncated && (
            <p>The report shows the most recent 240 calendar months.</p>
          )}
          <details>
            <summary>How these stories are calculated</summary>
            <p>
              Saved genre tags are applied consistently across your library;
              they reflect your saved tags rather than historical labels.
            </p>
            <ul>
              {data.rules.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
            <p>
              Plays without recorded duration are excluded from hours listened.
              First listened means first in your imported library, never first
              ever.
            </p>
            <details>
              <summary>Technical details</summary>
              <p className="muted">
                Metadata snapshot {data.revision}; genre mapping{' '}
                {data.mapping_revision}.
              </p>
            </details>
          </details>
        </details>
      </section>
      <Favorites query={query} />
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
          points={genrePoints}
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
                    listens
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
          {visibleTurns.map(({ item, rising }) => (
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
                  {eraNameByMonth.get(item.month) ||
                    rising?.name ||
                    'A new direction'}
                </strong>
                <em>{item.persistence}</em>
              </span>
            </button>
          ))}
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
                initial={eraNameByMonth.get(turn.month) || ''}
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
          points={artistPoints}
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
