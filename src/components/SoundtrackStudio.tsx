import { lazy, Suspense, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import type {
  SoundtrackJob,
  SoundtrackOptions,
  SoundtrackPreview,
  SoundtrackSetup,
} from '../shared/soundtrack';
import {
  soundtrackDefaultTitles,
  soundtrackLanguages,
  soundtrackModeLabels,
  soundtrackThemes,
} from '../shared/soundtrack';
import { SoundtrackExclusions } from './SoundtrackExclusions';
import { InlineError } from './ui';
import './favorites/soundtrack.css';

const SoundtrackPlayer = lazy(() => import('./SoundtrackPlayer'));
export function SoundtrackStudio({
  timezone,
  revision,
}: {
  timezone: string;
  revision: number;
}) {
  const [settings, setSettings] = useState<Omit<SoundtrackOptions, 'timezone'>>(
    {
      period: 'full',
      from: '',
      to: '',
      mode: 'rolling',
      metric: 'hours',
      top: 7,
      seconds: 45,
      theme: 'mixtape',
      title: soundtrackDefaultTitles.en,
      language: 'en',
      exclude_genres: [],
      exclude_artists: [],
    },
  );
  const [preview, setPreview] = useState<SoundtrackPreview | null>(null);
  const [job, setJob] = useState<SoundtrackJob | null>(null);
  const [pendingAction, setPendingAction] = useState<
    'preview' | 'export' | 'cancel' | null
  >(null);
  const pending = pendingAction !== null;
  const [error, setError] = useState('');
  const client = useQueryClient();
  const bounds = useQuery({
    queryKey: ['soundtrack-bounds', timezone, revision],
    queryFn: () =>
      api<SoundtrackSetup>(
        '/api/soundtrack?timezone=' + encodeURIComponent(timezone),
      ),
    refetchInterval: 60000,
  });
  const previous = useQuery({
    queryKey: ['soundtrack-jobs'],
    queryFn: () => api<{ jobs: SoundtrackJob[] }>('/api/soundtrack/jobs'),
    enabled: !job,
    staleTime: 0,
  });
  const activeJob = job ?? previous.data?.jobs?.[0] ?? null;
  const status = useQuery({
    queryKey: ['soundtrack-job', activeJob?.id],
    queryFn: () => api<SoundtrackJob>('/api/soundtrack/jobs/' + activeJob!.id),
    enabled: Boolean(activeJob),
    refetchInterval: (query) =>
      (query.state.data?.status ?? activeJob?.status) === 'rendering' &&
      !query.state.error
        ? 1000
        : false,
  });
  const currentJob = status.data ?? activeJob;
  const options: SoundtrackOptions = {
    ...settings,
    timezone,
    title: settings.title.trim(),
    from:
      settings.period === 'full' ? (bounds.data?.from ?? '') : settings.from,
    to: settings.period === 'full' ? (bounds.data?.to ?? '') : settings.to,
  };
  const same =
    preview &&
    Object.entries(options).every(
      ([key, value]) =>
        JSON.stringify(preview.data.options[key as keyof SoundtrackOptions]) ===
        JSON.stringify(value),
    );
  const stale =
    preview && bounds.data && preview.data.revision !== bounds.data.revision;
  const expired = preview && Date.parse(preview.expires_at) <= Date.now();
  const valid = Boolean(
    bounds.data?.from &&
    options.from >= bounds.data.from &&
    options.to <= bounds.data.to! &&
    options.from <= options.to &&
    options.title.trim() &&
    options.seconds >= 15 &&
    options.seconds <= 90,
  );
  const rendering = currentJob?.status === 'rendering' && !status.error;
  function update<K extends keyof typeof settings>(
    key: K,
    value: (typeof settings)[K],
  ) {
    setSettings((old) => ({ ...old, [key]: value }));
  }
  async function action(
    kind: 'preview' | 'export' | 'cancel',
    fn: () => Promise<void>,
  ) {
    setPendingAction(kind);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Video request failed.');
    } finally {
      setPendingAction(null);
    }
  }
  return (
    <section className="soundtrack-studio" aria-labelledby="soundtrack-heading">
      <div className="soundtrack-head">
        <h2 className="sr-only" id="soundtrack-heading">
          Soundtrack video
        </h2>
        <p>
          Make a vertical artist race from your listening history. Its period is
          independent of the dashboard filters.
        </p>
      </div>
      {!bounds.data && !bounds.error && (
        <p role="status">Loading your full listening period…</p>
      )}
      {bounds.error && (
        <InlineError
          title={
            bounds.data
              ? "Couldn't refresh your listening period."
              : "Couldn't load your listening period."
          }
          message={bounds.error.message}
          onRetry={() => void bounds.refetch()}
          retryDisabled={bounds.isFetching}
        />
      )}
      {bounds.data && !bounds.data.from && (
        <p>Import music history to create your video.</p>
      )}
      {bounds.data?.from && (
        <div className="soundtrack-workspace">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void action('preview', async () => {
                const built = await api<SoundtrackPreview>(
                  '/api/soundtrack/previews',
                  {
                    method: 'POST',
                    body: JSON.stringify({
                      ...options,
                      title: options.title.trim(),
                    }),
                  },
                );
                // New listens may have arrived since the period was read. The
                // preview carries the period it was built from, so adopt it;
                // otherwise the export waits for the next poll.
                client.setQueryData<SoundtrackSetup>(
                  ['soundtrack-bounds', timezone, revision],
                  (old) => old && { ...old, ...built.data.bounds },
                );
                setPreview(built);
              });
            }}
          >
            <label className="soundtrack-full">
              <input
                type="checkbox"
                checked={settings.period === 'full'}
                onChange={(event) =>
                  setSettings((old) => ({
                    ...old,
                    period: event.target.checked ? 'full' : 'custom',
                    from: options.from,
                    to: options.to,
                  }))
                }
              />{' '}
              Full history — first to latest recorded song
            </label>
            <div className="soundtrack-fields">
              <label>
                Video starts
                <input
                  type="date"
                  aria-label="Video starts"
                  min={bounds.data.from}
                  max={bounds.data.to!}
                  value={options.from}
                  disabled={settings.period === 'full'}
                  required
                  onChange={(event) => update('from', event.target.value)}
                />
              </label>
              <label>
                Video ends
                <input
                  type="date"
                  aria-label="Video ends"
                  min={options.from || bounds.data.from}
                  max={bounds.data.to!}
                  value={options.to}
                  disabled={settings.period === 'full'}
                  required
                  onChange={(event) => update('to', event.target.value)}
                />
              </label>
              <label>
                Ranking window
                <select
                  value={settings.mode}
                  onChange={(event) =>
                    update(
                      'mode',
                      event.target.value as SoundtrackOptions['mode'],
                    )
                  }
                >
                  {Object.entries(soundtrackModeLabels).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Rank artists by
                <select
                  value={settings.metric}
                  onChange={(event) =>
                    update(
                      'metric',
                      event.target.value as SoundtrackOptions['metric'],
                    )
                  }
                >
                  <option value="hours">Listening hours</option>
                  <option value="events">Listening events</option>
                </select>
              </label>
              <label>
                Artists shown
                <select
                  value={settings.top}
                  onChange={(event) =>
                    update(
                      'top',
                      Number(event.target.value) as SoundtrackOptions['top'],
                    )
                  }
                >
                  {[5, 7, 10].map((n) => (
                    <option key={n} value={n}>
                      Top {n}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Video length (seconds)
                <input
                  type="number"
                  min="15"
                  max="90"
                  step="1"
                  value={settings.seconds}
                  onChange={(event) =>
                    update('seconds', Number(event.target.value))
                  }
                  required
                />
              </label>
              <label>
                Video theme
                <select
                  value={settings.theme}
                  onChange={(event) =>
                    update(
                      'theme',
                      event.target.value as SoundtrackOptions['theme'],
                    )
                  }
                >
                  {Object.entries(soundtrackThemes).map(([theme, label]) => (
                    <option key={theme} value={theme}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Video language
                <select
                  value={settings.language}
                  onChange={(event) => {
                    const language = event.target
                      .value as SoundtrackOptions['language'];
                    setSettings((old) => ({
                      ...old,
                      language,
                      title:
                        old.title === soundtrackDefaultTitles[old.language]
                          ? soundtrackDefaultTitles[language]
                          : old.title,
                    }));
                  }}
                >
                  {Object.entries(soundtrackLanguages).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Video title
                <input
                  maxLength={70}
                  value={settings.title}
                  onChange={(event) => update('title', event.target.value)}
                  required
                />
              </label>
              <SoundtrackExclusions
                label="Exclude genres"
                noun="genre"
                choices={bounds.data.genres.map((genre) => ({
                  key: genre,
                  name: genre,
                }))}
                selected={settings.exclude_genres}
                onChange={(genres) => update('exclude_genres', genres)}
              />
              <SoundtrackExclusions
                label="Exclude artists"
                noun="artist"
                choices={bounds.data.artists}
                selected={settings.exclude_artists}
                onChange={(artists) => update('exclude_artists', artists)}
              />
            </div>
            <p className="muted">
              Available: {bounds.data.from} to {bounds.data.to} · {timezone}.
              Dates include the whole selected day.
            </p>
            <p>
              {settings.mode === 'rolling'
                ? 'Ranks the previous 12 calendar months as time moves forward.'
                : settings.mode === 'year'
                  ? 'Starts counting again each calendar year.'
                  : 'Builds up totals from the start of your selected period.'}{' '}
              All windows stay within your selected dates. Merged artist names
              count together.
            </p>
            <button type="submit" disabled={pending || !valid}>
              {pendingAction === 'preview'
                ? 'Building preview…'
                : 'Update video preview'}
            </button>
            {pendingAction === 'preview' && (
              <p role="status">Building video preview…</p>
            )}
            {!valid && (
              <p role="status">
                Choose a title, a 15–90 second duration, and dates within your
                recorded history.
              </p>
            )}
          </form>
          <div>
            {preview ? (
              <>
                <div className="soundtrack-player">
                  <Suspense fallback={<p>Loading video preview…</p>}>
                    <SoundtrackPlayer key={preview.id} data={preview.data} />
                  </Suspense>
                </div>
                <p className="muted">
                  1080 × 1920 · 30 fps · silent MP4. Add music in Instagram when
                  sharing.
                </p>
                {(!same || stale || expired) && (
                  <p role="status">
                    Update the preview to include your latest settings and
                    history before exporting.
                  </p>
                )}
                <button
                  type="button"
                  disabled={
                    pending || rendering || !same || Boolean(stale || expired)
                  }
                  onClick={() =>
                    void action('export', async () =>
                      setJob(
                        await api<SoundtrackJob>('/api/soundtrack/jobs', {
                          method: 'POST',
                          body: JSON.stringify({ preview_id: preview.id }),
                        }),
                      ),
                    )
                  }
                >
                  {pendingAction === 'export'
                    ? 'Starting export…'
                    : 'Export MP4'}
                </button>
                {pendingAction === 'export' && (
                  <p role="status">Starting MP4 export…</p>
                )}
              </>
            ) : (
              <p className="soundtrack-placeholder">
                Choose your period and update the preview to watch the race.
              </p>
            )}
            {currentJob?.status === 'rendering' && (
              <div role="status">
                <p>Rendering video: {Math.round(currentJob.progress * 100)}%</p>
                <progress
                  max={1}
                  value={currentJob.progress}
                  aria-label="Video rendering progress"
                />
                <button
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    void action('cancel', async () => {
                      const cancelled = await api<SoundtrackJob>(
                        '/api/soundtrack/jobs/' + currentJob.id,
                        { method: 'DELETE' },
                      );
                      client.setQueryData(
                        ['soundtrack-job', currentJob.id],
                        cancelled,
                      );
                      setJob(cancelled);
                    })
                  }
                >
                  {pendingAction === 'cancel'
                    ? 'Cancelling export…'
                    : 'Cancel video export'}
                </button>
                {pendingAction === 'cancel' && (
                  <p role="status">Cancelling video export…</p>
                )}
              </div>
            )}
            {currentJob?.status === 'done' && !status.error && (
              <p>
                <a
                  className="button"
                  href={'/api/soundtrack/jobs/' + currentJob.id + '/download'}
                  download
                >
                  Download MP4
                </a>
                <br />
                <small>
                  This rendered video is available for one hour. It keeps the
                  settings used when export began.
                </small>
              </p>
            )}
            {currentJob?.status === 'cancelled' && (
              <p role="status">Video export cancelled.</p>
            )}
            {error ? (
              <InlineError message={error} />
            ) : currentJob?.error ? (
              <InlineError message={currentJob.error} />
            ) : status.error ? (
              <InlineError
                title="Couldn't refresh video status."
                message={status.error.message}
                onRetry={() => void status.refetch()}
                retryLabel="Refresh video status"
                retryDisabled={status.isFetching}
              />
            ) : previous.error && !job ? (
              <InlineError
                title="Couldn't check for recent video exports."
                message={previous.error.message}
                onRetry={() => void previous.refetch()}
                retryDisabled={previous.isFetching}
              />
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}
