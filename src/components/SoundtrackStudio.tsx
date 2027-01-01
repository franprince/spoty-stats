import {
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, Check, ChevronDown } from 'lucide-react';
import { api } from '../api';
import { isInvertedDateRange as hasInvertedDateRange } from '../shared/calendar';
import { formatCalendarDate } from '../shared/format';
import type {
  SoundtrackBounds,
  SoundtrackChoices,
  SoundtrackJob,
  SoundtrackOptions,
  SoundtrackPreview,
} from '../shared/soundtrack';
import {
  soundtrackDefaultTitles,
  soundtrackLanguages,
  soundtrackModeLabels,
  soundtrackThemes,
} from '../shared/soundtrack';
import { parseChapters } from '../shared/chapters';
import { counted } from '../shared/labels';
import type { Filters } from '../shared/types';
import { orderPeriodChapters } from './filters/period-chapters';
import { yearChoices, type RecordedSpan } from './filters/period-years';
import {
  clampDateRange,
  clampYearRange,
  matchSoundtrackPreset,
  resolveDashboardPeriod,
  type PreferredSoundtrackPreset,
} from './favorites/soundtrack-presets';
import {
  SoundtrackExclusions,
  type ExclusionChoice,
} from './SoundtrackExclusions';
import {
  Button,
  ButtonLink,
  Chip,
  DateSwapButton,
  DisclosureOverrideBadge,
  DisclosureResetFooter,
  ErrorBoundary,
  Field,
  formatDisclosureOverrides,
  InlineError,
  Input,
  Select,
} from './ui';
import { lazyWithRetry } from '../lib/lazy-recovery';
import './favorites/soundtrack.css';

const SoundtrackPlayer = lazyWithRetry(() => import('./SoundtrackPlayer'), {
  key: 'soundtrack-player',
});

const STATUS_POLL_INTERVAL_MS = 1000;
const MAX_TIMEOUT_MS = 2_147_483_647;
const EMPTY_ARTIST_CHOICES: ExclusionChoice[] = [];

function parseDurationSeconds(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= 15 && parsed <= 90
    ? parsed
    : null;
}

export function SoundtrackStudio({
  timezone,
  active = true,
  filters,
  archive,
}: {
  timezone: string;
  revision?: number;
  active?: boolean;
  filters?: Filters;
  archive?: RecordedSpan;
}) {
  const fieldId = useId();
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
  const [secondsDraft, setSecondsDraft] = useState('45');
  const [selectedPreset, setSelectedPreset] =
    useState<PreferredSoundtrackPreset | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  // Field errors stay quiet while typing: a field shows its error once it has
  // been left, or once a preview was asked for with invalid settings.
  const [touched, setTouched] = useState<
    Partial<Record<'from' | 'to' | 'seconds' | 'title', true>>
  >({});
  const [attempted, setAttempted] = useState(false);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const moreSummaryRef = useRef<HTMLElement>(null);
  const fromInputRef = useRef<HTMLInputElement>(null);
  const toInputRef = useRef<HTMLInputElement>(null);
  const secondsInputRef = useRef<HTMLInputElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<SoundtrackPreview | null>(null);
  const [jobState, setJobState] = useState<{
    job: SoundtrackJob;
    updatedAt: number;
  } | null>(null);
  const [expirationTick, setExpirationTick] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const client = useQueryClient();
  const job = jobState?.job ?? null;
  const syncRecentJob = useCallback(
    (updated: SoundtrackJob) => {
      client.setQueryData<{ jobs: SoundtrackJob[] }>(
        ['soundtrack-jobs'],
        (old) => {
          const existing = old?.jobs ?? [];
          const index = existing.findIndex((item) => item.id === updated.id);
          if (index === -1) {
            return { jobs: [updated, ...existing] };
          }
          const next = [...existing];
          next[index] = updated;
          return { jobs: next };
        },
      );
    },
    [client],
  );
  const bounds = useQuery({
    queryKey: ['soundtrack', timezone],
    queryFn: ({ signal }) =>
      api<SoundtrackBounds>(
        '/api/soundtrack?timezone=' + encodeURIComponent(timezone),
        { signal },
      ),
    enabled: active,
  });
  const chaptersQuery = useQuery({
    queryKey: ['chapters'],
    queryFn: () => api<unknown>('/api/chapters'),
    enabled: active,
  });
  const previous = useQuery({
    queryKey: ['soundtrack-jobs'],
    queryFn: () => api<{ jobs: SoundtrackJob[] }>('/api/soundtrack/jobs'),
    enabled: active && !job,
    staleTime: 0,
  });
  const activeJob = job ?? previous.data?.jobs?.[0] ?? null;
  const activeJobUpdatedAt = jobState
    ? jobState.updatedAt
    : previous.dataUpdatedAt;
  const cachedStatus = activeJob
    ? client.getQueryData<SoundtrackJob>(['soundtrack-job', activeJob.id])
    : undefined;
  const effectiveStatus = (cachedStatus ?? activeJob)?.status;
  const status = useQuery({
    queryKey: ['soundtrack-job', activeJob?.id],
    queryFn: async () => {
      const next = await api<SoundtrackJob>(
        '/api/soundtrack/jobs/' + activeJob!.id,
      );
      syncRecentJob(next);
      return next;
    },
    enabled: active && effectiveStatus === 'rendering',
    initialData: activeJob ?? undefined,
    initialDataUpdatedAt: activeJob ? activeJobUpdatedAt : undefined,
    staleTime: STATUS_POLL_INTERVAL_MS,
    refetchInterval: (query) =>
      active &&
      (query.state.data?.status ?? activeJob?.status) === 'rendering' &&
      !query.state.error
        ? STATUS_POLL_INTERVAL_MS
        : false,
  });
  const currentJob = status.data ?? activeJob;
  const parsedSeconds = parseDurationSeconds(secondsDraft);
  const options: SoundtrackOptions = {
    ...settings,
    seconds: parsedSeconds ?? settings.seconds,
    timezone,
    title: settings.title.trim(),
    from:
      settings.period === 'full' ? (bounds.data?.from ?? '') : settings.from,
    to: settings.period === 'full' ? (bounds.data?.to ?? '') : settings.to,
  };
  const same =
    preview &&
    parsedSeconds !== null &&
    Object.entries(options).every(
      ([key, value]) =>
        JSON.stringify(preview.data.options[key as keyof SoundtrackOptions]) ===
        JSON.stringify(value),
    );
  const stale =
    preview && bounds.data && preview.data.revision !== bounds.data.revision;
  const expired = preview && Date.parse(preview.expires_at) <= Date.now();
  const boundsFrom = bounds.data?.from ?? '';
  const boundsTo = bounds.data?.to ?? '';
  const orderedChapters = useMemo(
    () => orderPeriodChapters(parseChapters(chaptersQuery.data)),
    [chaptersQuery.data],
  );
  const availableChapters = useMemo(
    () =>
      boundsFrom && boundsTo
        ? orderedChapters.filter(
            (chapter) =>
              clampDateRange(
                chapter.from_day,
                chapter.to_day,
                boundsFrom,
                boundsTo,
              ) !== null,
          )
        : [],
    [orderedChapters, boundsFrom, boundsTo],
  );
  const years = useMemo(
    () =>
      yearChoices(
        boundsFrom && boundsTo
          ? {
              first_day: boundsFrom,
              last_day: boundsTo,
              day: archive?.day,
            }
          : undefined,
      ),
    [boundsFrom, boundsTo, archive?.day],
  );
  const matchedPreset = matchSoundtrackPreset(
    settings.period,
    options.from,
    options.to,
    years,
    availableChapters,
    boundsFrom,
    boundsTo,
    selectedPreset,
  );
  const matchedYear = matchedPreset.kind === 'year' ? matchedPreset.year : null;
  const matchedChapter =
    matchedPreset.kind === 'chapter' ? matchedPreset.chapter : null;
  const dashboardPeriod = resolveDashboardPeriod(
    filters,
    archive,
    boundsFrom,
    boundsTo,
    timezone,
    orderedChapters,
  );
  const dashboardPeriodApplied = Boolean(
    dashboardPeriod &&
    settings.period === 'custom' &&
    options.from === dashboardPeriod.from &&
    options.to === dashboardPeriod.to,
  );
  const fromError =
    settings.period === 'custom' && boundsFrom && boundsTo
      ? !options.from
        ? 'Choose a start date.'
        : options.from < boundsFrom || options.from > boundsTo
          ? `Choose a start date between ${formatCalendarDate(boundsFrom)} and ${formatCalendarDate(boundsTo)}.`
          : ''
      : '';
  const toError =
    settings.period === 'custom' && boundsFrom && boundsTo
      ? !options.to
        ? 'Choose an end date.'
        : options.to < boundsFrom || options.to > boundsTo
          ? `Choose an end date between ${formatCalendarDate(boundsFrom)} and ${formatCalendarDate(boundsTo)}.`
          : hasInvertedDateRange(options.from, options.to)
            ? 'End date must be on or after the start date.'
            : ''
      : '';
  const trimmedSeconds = secondsDraft.trim();
  const secondsError =
    parsedSeconds !== null
      ? ''
      : !trimmedSeconds || /^-?\d+$/.test(trimmedSeconds)
        ? 'Choose a duration between 15 and 90 seconds.'
        : 'Enter a whole number of seconds between 15 and 90.';
  const titleError = !options.title ? 'Enter a video title.' : '';
  const shown = (field: keyof typeof touched, message: string) =>
    touched[field] || attempted ? message : '';
  const isInvertedDateRange = Boolean(
    toError &&
    hasInvertedDateRange(options.from, options.to) &&
    options.to >= boundsFrom &&
    options.to <= boundsTo,
  );
  const canSwapDates = Boolean(
    settings.period === 'custom' &&
    boundsFrom &&
    boundsTo &&
    hasInvertedDateRange(options.from, options.to) &&
    options.from >= boundsFrom &&
    options.from <= boundsTo &&
    options.to >= boundsFrom &&
    options.to <= boundsTo,
  );
  const fromShown = shown('from', fromError);
  const toShown =
    touched.to || attempted || (touched.from && isInvertedDateRange)
      ? toError
      : '';
  const secondsShown = shown('seconds', secondsError);
  const titleShown = shown('title', titleError);
  const hasCollapsedError = Boolean(secondsShown || titleShown);
  const showMore = moreOpen || hasCollapsedError;
  const choices = useQuery({
    queryKey: ['soundtrack-choices'],
    queryFn: ({ signal }) =>
      api<SoundtrackChoices>('/api/soundtrack/choices', { signal }),
    enabled: active && showMore,
  });
  const choicesLoading =
    !choices.data && (!choices.error || choices.isFetching);
  const choicesError = !choices.data ? choices.error : null;
  const moreOverrides: string[] = [];
  if (settings.top !== 7) moreOverrides.push(`Top ${settings.top}`);
  if (options.seconds !== 45) moreOverrides.push(`${options.seconds}s`);
  if (settings.theme !== 'mixtape') {
    moreOverrides.push(soundtrackThemes[settings.theme]);
  }
  if (settings.language !== 'en') {
    moreOverrides.push(soundtrackLanguages[settings.language]);
  }
  if (options.title !== soundtrackDefaultTitles[settings.language]) {
    moreOverrides.push('Custom title');
  }
  if (settings.exclude_genres.length > 0) {
    moreOverrides.push(
      `${counted(settings.exclude_genres.length, 'genre')} excluded`,
    );
  }
  if (settings.exclude_artists.length > 0) {
    moreOverrides.push(
      `${counted(settings.exclude_artists.length, 'artist')} excluded`,
    );
  }
  const { count: moreOverrideCount, summary: moreOverrideSummary } =
    formatDisclosureOverrides(moreOverrides);
  const resetMoreOptions = () => {
    setSettings((old) => ({
      ...old,
      top: 7,
      seconds: 45,
      theme: 'mixtape',
      language: 'en',
      title: soundtrackDefaultTitles.en,
      exclude_genres: [],
      exclude_artists: [],
    }));
    setSecondsDraft('45');
    setTouched((old) => ({ ...old, seconds: undefined, title: undefined }));
  };
  const genreChoices = useMemo(
    () =>
      (choices.data?.genres ?? []).map((genre) => ({
        key: genre,
        name: genre,
      })),
    [choices.data?.genres],
  );
  const artistChoices = choices.data?.artists ?? EMPTY_ARTIST_CHOICES;
  const handleExcludeGenres = useCallback((genres: string[]) => {
    setSettings((old) => ({ ...old, exclude_genres: genres }));
  }, []);
  const handleExcludeArtists = useCallback((artists: string[]) => {
    setSettings((old) => ({ ...old, exclude_artists: artists }));
  }, []);
  const valid = Boolean(
    boundsFrom && !fromError && !toError && !secondsError && !titleError,
  );
  const previewButtonLabel = preview
    ? 'Update video preview'
    : 'Create video preview';
  const fromInputId = `${fieldId}-from`;
  const toInputId = `${fieldId}-to`;
  const secondsInputId = `${fieldId}-seconds`;
  const titleInputId = `${fieldId}-title`;
  const fromErrorId = `${fieldId}-from-error`;
  const toErrorId = `${fieldId}-to-error`;
  const secondsErrorId = `${fieldId}-seconds-error`;
  const titleErrorId = `${fieldId}-title-error`;
  useEffect(() => {
    if (hasCollapsedError && detailsRef.current && !detailsRef.current.open) {
      detailsRef.current.open = true;
      setMoreOpen(true);
    }
  }, [hasCollapsedError]);
  const jobExpiresAt =
    currentJob?.status === 'done' ? Date.parse(currentJob.expires_at) : NaN;
  const jobExpired =
    Number.isFinite(jobExpiresAt) && jobExpiresAt <= Date.now();
  useEffect(() => {
    if (!active || !Number.isFinite(jobExpiresAt)) return;
    const remaining = jobExpiresAt - Date.now();
    if (remaining <= 0) return;
    const timer = setTimeout(
      () => setExpirationTick((tick) => tick + 1),
      Math.min(remaining, MAX_TIMEOUT_MS),
    );
    return () => clearTimeout(timer);
  }, [active, jobExpiresAt, expirationTick]);
  const rendering = currentJob?.status === 'rendering' && !status.error;
  const previewReady = Boolean(preview && same && !stale && !expired);
  const downloadReady =
    currentJob?.status === 'done' && !jobExpired && !status.error;
  const downloadMatchesPreview = Boolean(
    previewReady && downloadReady && currentJob?.preview_id === preview?.id,
  );
  const exportDisabled = pending || rendering || !previewReady;
  const previewButtonVariant = previewReady ? 'secondary' : 'primary';
  const exportButtonVariant =
    !exportDisabled && !downloadMatchesPreview ? 'primary' : 'secondary';
  const downloadLinkVariant = downloadMatchesPreview ? 'primary' : 'secondary';
  function update<K extends keyof typeof settings>(
    key: K,
    value: (typeof settings)[K],
  ) {
    if (key === 'from' || key === 'to') setSelectedPreset(null);
    setSettings((old) => ({ ...old, [key]: value }));
  }
  async function action(fn: () => Promise<void>) {
    setPending(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Video request failed.');
    } finally {
      setPending(false);
    }
  }
  function touch(field: keyof typeof touched) {
    setTouched((old) => (old[field] ? old : { ...old, [field]: true }));
  }
  function requestPreview() {
    if (pending) return;
    if (!valid) {
      setAttempted(true);
      if (
        (secondsError || titleError) &&
        detailsRef.current &&
        !detailsRef.current.open
      ) {
        detailsRef.current.open = true;
        setMoreOpen(true);
      }
      if (fromError) {
        fromInputRef.current?.focus();
      } else if (toError) {
        toInputRef.current?.focus();
      } else if (secondsError) {
        secondsInputRef.current?.focus();
      } else if (titleError) {
        titleInputRef.current?.focus();
      }
      return;
    }
    setAttempted(false);
    void action(async () => {
      const built = await api<SoundtrackPreview>('/api/soundtrack/previews', {
        method: 'POST',
        body: JSON.stringify({
          ...options,
          title: options.title.trim(),
        }),
      });
      // New listens may have arrived since the period was read. The
      // preview carries the period it was built from, so adopt it;
      // otherwise the export waits for the next poll.
      client.setQueryData<SoundtrackBounds>(
        ['soundtrack', timezone],
        (old) => old && { ...old, ...built.data.bounds },
      );
      setPreview(built);
    });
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
      {/* Only a failed first load: a failed background refetch keeps the
          period it already has without a banner. */}
      {!bounds.data && bounds.error && (
        <InlineError
          title="Couldn't load your listening period."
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
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              requestPreview();
            }}
          >
            <div
              className="soundtrack-presets"
              role="group"
              aria-label="Period presets"
            >
              <div className="ui-chips is-segmented soundtrack-preset-chips">
                <Chip
                  selected={settings.period === 'full'}
                  onClick={() => {
                    setSelectedPreset(null);
                    setSettings((old) => ({
                      ...old,
                      period: 'full',
                      from: boundsFrom,
                      to: boundsTo,
                    }));
                  }}
                >
                  Full history
                </Chip>
                <Chip
                  selected={matchedPreset.kind === 'custom'}
                  onClick={() => {
                    if (settings.period === 'full') {
                      setSelectedPreset(null);
                      setSettings((old) => ({
                        ...old,
                        period: 'custom',
                        from: boundsFrom,
                        to: boundsTo,
                      }));
                    } else {
                      fromInputRef.current?.focus();
                    }
                  }}
                >
                  Custom dates
                </Chip>
              </div>
              <Select
                className={`is-compact${matchedYear === null ? '' : ' is-chosen'}`}
                aria-label="Calendar year"
                value={matchedYear === null ? '' : String(matchedYear)}
                disabled={years.length === 0}
                onChange={(event) => {
                  const year = Number(event.target.value);
                  const range = clampYearRange(year, boundsFrom, boundsTo);
                  if (!range) return;
                  setSelectedPreset({ kind: 'year', year });
                  setSettings((old) => ({
                    ...old,
                    period: 'custom',
                    from: range.from,
                    to: range.to,
                  }));
                }}
              >
                <option value="" disabled>
                  Year
                </option>
                {years.map((choice) => (
                  <option key={choice.year} value={choice.year}>
                    {choice.label}
                  </option>
                ))}
              </Select>
              {availableChapters.length > 0 && (
                <Select
                  className={`is-compact${matchedChapter === null ? '' : ' is-chosen'}`}
                  aria-label="Life chapter"
                  value={matchedChapter?.id ?? ''}
                  onChange={(event) => {
                    const picked = availableChapters.find(
                      (item) => item.id === event.target.value,
                    );
                    if (!picked) return;
                    const range = clampDateRange(
                      picked.from_day,
                      picked.to_day,
                      boundsFrom,
                      boundsTo,
                    );
                    if (!range) return;
                    setSelectedPreset({ kind: 'chapter', id: picked.id });
                    setSettings((old) => ({
                      ...old,
                      period: 'custom',
                      from: range.from,
                      to: range.to,
                    }));
                  }}
                >
                  <option value="" disabled>
                    Chapter
                  </option>
                  {availableChapters.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </Select>
              )}
              {dashboardPeriod && (
                <Button
                  type="button"
                  variant="quiet"
                  size="compact"
                  className="soundtrack-dashboard-shortcut"
                  aria-disabled={dashboardPeriodApplied}
                  onClick={() => {
                    if (dashboardPeriodApplied) return;
                    setSelectedPreset(null);
                    setSettings((old) => ({
                      ...old,
                      period: 'custom',
                      from: dashboardPeriod.from,
                      to: dashboardPeriod.to,
                    }));
                  }}
                >
                  {dashboardPeriodApplied && (
                    <Check size={14} aria-hidden="true" />
                  )}
                  {dashboardPeriodApplied
                    ? `Using dashboard period (${dashboardPeriod.label})`
                    : `Use dashboard period (${dashboardPeriod.label})`}
                </Button>
              )}
            </div>
            <div className="soundtrack-fields">
              <div
                className={
                  canSwapDates
                    ? 'soundtrack-date-range is-inverted'
                    : 'soundtrack-date-range'
                }
              >
                <Field
                  label="Video starts"
                  htmlFor={fromInputId}
                  error={fromShown}
                  errorId={fromErrorId}
                  errorLive="polite"
                >
                  <Input
                    ref={fromInputRef}
                    id={fromInputId}
                    type="date"
                    aria-label="Video starts"
                    aria-invalid={fromShown ? true : undefined}
                    aria-describedby={fromShown ? fromErrorId : undefined}
                    min={bounds.data.from}
                    max={bounds.data.to!}
                    value={options.from}
                    disabled={settings.period === 'full'}
                    required
                    onChange={(event) => update('from', event.target.value)}
                    onBlur={() => touch('from')}
                  />
                </Field>
                {canSwapDates && (
                  <DateSwapButton
                    className="soundtrack-date-swap"
                    title="Swap start and end dates"
                    focusTargetRef={fromInputRef}
                    onSwap={() => {
                      setSelectedPreset(null);
                      setSettings((old) => ({
                        ...old,
                        from: options.to,
                        to: options.from,
                      }));
                    }}
                  >
                    <ArrowLeftRight size={14} aria-hidden="true" />
                    Swap
                  </DateSwapButton>
                )}
                <Field
                  label="Video ends"
                  htmlFor={toInputId}
                  error={toShown}
                  errorId={toErrorId}
                  errorLive="polite"
                >
                  <Input
                    ref={toInputRef}
                    id={toInputId}
                    type="date"
                    aria-label="Video ends"
                    aria-invalid={toShown ? true : undefined}
                    aria-describedby={toShown ? toErrorId : undefined}
                    min={options.from || bounds.data.from}
                    max={bounds.data.to!}
                    value={options.to}
                    disabled={settings.period === 'full'}
                    required
                    onChange={(event) => update('to', event.target.value)}
                    onBlur={() => touch('to')}
                  />
                </Field>
              </div>
              <Field label="Ranking window">
                <Select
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
                </Select>
              </Field>
              <Field label="Rank artists by">
                <Select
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
                </Select>
              </Field>
            </div>
            <p className="ui-muted">
              Available: {bounds.data.from} to {bounds.data.to} · {timezone}.
              Dates include the whole selected day.
            </p>
            <div className="soundtrack-actions">
              <Button
                type="submit"
                variant={previewButtonVariant}
                disabled={pending}
              >
                {previewButtonLabel}
              </Button>
            </div>
            <details
              ref={detailsRef}
              className="soundtrack-more"
              open={showMore}
              onToggle={(event) => {
                if (hasCollapsedError && !event.currentTarget.open) {
                  event.currentTarget.open = true;
                  setMoreOpen(true);
                  return;
                }
                setMoreOpen(event.currentTarget.open);
              }}
            >
              <summary ref={moreSummaryRef} className="soundtrack-more-summary">
                <span className="soundtrack-more-heading">
                  <span className="ui-disclosure-title-row">
                    <span className="soundtrack-more-title">
                      More video options
                    </span>
                    <DisclosureOverrideBadge count={moreOverrideCount} />
                  </span>
                  <span
                    className={`soundtrack-more-subtitle${moreOverrideCount > 0 ? ' is-active' : ''}`}
                  >
                    {moreOverrideCount > 0
                      ? moreOverrideSummary
                      : 'Artists, length, theme, language, title, exclusions'}
                  </span>
                </span>
                <ChevronDown
                  className="soundtrack-more-chevron"
                  size={18}
                  aria-hidden="true"
                />
              </summary>
              <div className="soundtrack-more-body">
                <div className="soundtrack-fields">
                  <Field label="Artists shown">
                    <Select
                      value={settings.top}
                      onChange={(event) =>
                        update(
                          'top',
                          Number(
                            event.target.value,
                          ) as SoundtrackOptions['top'],
                        )
                      }
                    >
                      {[5, 7, 10].map((n) => (
                        <option key={n} value={n}>
                          Top {n}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    label="Video length (seconds)"
                    htmlFor={secondsInputId}
                    error={secondsShown}
                    errorId={secondsErrorId}
                    errorLive="polite"
                  >
                    <Input
                      ref={secondsInputRef}
                      id={secondsInputId}
                      type="number"
                      inputMode="numeric"
                      aria-invalid={secondsShown ? true : undefined}
                      aria-describedby={
                        secondsShown ? secondsErrorId : undefined
                      }
                      min="15"
                      max="90"
                      step="1"
                      value={secondsDraft}
                      onChange={(event) => setSecondsDraft(event.target.value)}
                      onBlur={() => touch('seconds')}
                      required
                    />
                  </Field>
                  <Field label="Video theme">
                    <Select
                      value={settings.theme}
                      onChange={(event) =>
                        update(
                          'theme',
                          event.target.value as SoundtrackOptions['theme'],
                        )
                      }
                    >
                      {Object.entries(soundtrackThemes).map(
                        ([theme, label]) => (
                          <option key={theme} value={theme}>
                            {label}
                          </option>
                        ),
                      )}
                    </Select>
                  </Field>
                  <Field label="Video language">
                    <Select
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
                      {Object.entries(soundtrackLanguages).map(
                        ([key, label]) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ),
                      )}
                    </Select>
                  </Field>
                  <Field
                    label="Video title"
                    htmlFor={titleInputId}
                    error={titleShown}
                    errorId={titleErrorId}
                    errorLive="polite"
                  >
                    <Input
                      ref={titleInputRef}
                      id={titleInputId}
                      aria-invalid={titleShown ? true : undefined}
                      aria-describedby={titleShown ? titleErrorId : undefined}
                      maxLength={70}
                      value={settings.title}
                      onChange={(event) => update('title', event.target.value)}
                      onBlur={() => touch('title')}
                      required
                    />
                  </Field>
                  {showMore && (
                    <>
                      <SoundtrackExclusions
                        label="Exclude genres"
                        noun="genre"
                        choices={genreChoices}
                        selected={settings.exclude_genres}
                        onChange={handleExcludeGenres}
                        loading={choicesLoading}
                        error={Boolean(choicesError)}
                      />
                      <SoundtrackExclusions
                        label="Exclude artists"
                        noun="artist"
                        choices={artistChoices}
                        selected={settings.exclude_artists}
                        onChange={handleExcludeArtists}
                        loading={choicesLoading}
                        error={Boolean(choicesError)}
                      />
                      {choicesError && (
                        <InlineError
                          className="soundtrack-exclusions-error"
                          title="Couldn't load exclusion choices."
                          message={choicesError.message}
                          onRetry={() => void choices.refetch()}
                          retryDisabled={choices.isFetching}
                        />
                      )}
                    </>
                  )}
                </div>
                <p className="ui-muted">
                  {settings.mode === 'rolling'
                    ? 'Ranks the previous 12 calendar months as time moves forward.'
                    : settings.mode === 'year'
                      ? 'Starts counting again each calendar year.'
                      : 'Builds up totals from the start of your selected period.'}{' '}
                  All windows stay within your selected dates. Merged artist
                  names count together.
                </p>
                <DisclosureResetFooter
                  count={moreOverrideCount}
                  onReset={resetMoreOptions}
                  summaryRef={moreSummaryRef}
                />
              </div>
            </details>
          </form>
          <div>
            {preview ? (
              <>
                <div className="soundtrack-player">
                  <ErrorBoundary
                    tier="widget"
                    name="Video preview"
                    resetKey={preview.id}
                  >
                    <Suspense fallback={<p>Loading video preview…</p>}>
                      <SoundtrackPlayer key={preview.id} data={preview.data} />
                    </Suspense>
                  </ErrorBoundary>
                </div>
                <p className="ui-muted">
                  1080 × 1920 · 30 fps · silent MP4. Add music in Instagram when
                  sharing.
                </p>
                {(!same || stale || expired) && (
                  <p role="status">
                    Update the preview to include your latest settings and
                    history before exporting.
                  </p>
                )}
                <Button
                  type="button"
                  variant={exportButtonVariant}
                  disabled={exportDisabled}
                  onClick={() =>
                    void action(async () => {
                      const created = await api<SoundtrackJob>(
                        '/api/soundtrack/jobs',
                        {
                          method: 'POST',
                          body: JSON.stringify({ preview_id: preview.id }),
                        },
                      );
                      const updatedAt = Date.now();
                      client.setQueryData(
                        ['soundtrack-job', created.id],
                        created,
                        { updatedAt },
                      );
                      syncRecentJob(created);
                      setJobState({ job: created, updatedAt });
                    })
                  }
                >
                  Export MP4
                </Button>
              </>
            ) : (
              <div className="soundtrack-placeholder">
                <p>
                  Choose your period and click Create video preview to watch the
                  race.
                </p>
                <p className="ui-muted">1080 × 1920 · 30 fps · silent MP4</p>
              </div>
            )}
            {currentJob?.status === 'rendering' && (
              <div role="status">
                <p>Rendering video: {Math.round(currentJob.progress * 100)}%</p>
                <progress
                  max={1}
                  value={currentJob.progress}
                  aria-label="Video rendering progress"
                />
                <Button
                  type="button"
                  variant="destructive"
                  disabled={pending}
                  onClick={() =>
                    void action(async () => {
                      const cancelled = await api<SoundtrackJob>(
                        '/api/soundtrack/jobs/' + currentJob.id,
                        { method: 'DELETE' },
                      );
                      const updatedAt = Date.now();
                      client.setQueryData(
                        ['soundtrack-job', currentJob.id],
                        cancelled,
                        { updatedAt },
                      );
                      syncRecentJob(cancelled);
                      setJobState({ job: cancelled, updatedAt });
                    })
                  }
                >
                  Cancel video export
                </Button>
              </div>
            )}
            {downloadReady && (
              <p>
                <ButtonLink
                  variant={downloadLinkVariant}
                  href={'/api/soundtrack/jobs/' + currentJob.id + '/download'}
                  download
                >
                  Download MP4
                </ButtonLink>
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
            ) : previous.error && !job && !status.error ? (
              <InlineError
                title="Couldn't check for recent video exports."
                message={previous.error.message}
                onRetry={() => void previous.refetch()}
                retryDisabled={previous.isFetching}
              />
            ) : null}
            {/* Status polling stops on error, so this retry stays reachable
                whatever other error is showing. */}
            {status.error && (
              <InlineError
                title="Couldn't refresh video status."
                message={status.error.message}
                onRetry={() => void status.refetch()}
                retryLabel="Refresh video status"
                retryDisabled={status.isFetching}
              />
            )}
          </div>
        </div>
      )}
    </section>
  );
}
