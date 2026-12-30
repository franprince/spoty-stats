import { QueryFeedback } from '../QueryFeedback';
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowRight, TrendingDown, TrendingUp } from 'lucide-react';
import { api, number } from '../../api';
import { searchDelayMs } from '../../retained-query';
import { isValidIsoDate } from '../../shared/calendar';
import {
  comparePeriodsKey,
  isValidComparePeriods,
  readUrlCompare,
  writeUrlCompare,
} from '../../navigation';
import { Artwork } from '../Artwork';
import { ArtistThumbnail } from '../artwork/ArtistArt';
import {
  Button,
  Chip,
  Chips,
  DateSwapButton,
  Field,
  Input,
  Select,
} from '../ui';
import { ArrowLeftRight } from 'lucide-react';
import { useEntityDetails } from '../entity-details-context';
import { identityColor } from '../motion/identityColor';
import { MomentReplay } from '../motion/MomentReplay';
import { Turntable } from '../motion/Turntable';
import { useMotionPreference } from '../motion/motion-preference';
import { useMoment } from '../motion/useMoment';
import { yearChoices, type RecordedSpan } from '../filters/period-years';
import { orderPeriodChapters } from '../filters/period-chapters';
import { parseChapters } from '../../shared/chapters';
import type { EraSummary } from '../../shared/explore';
import type { ComparePeriods } from './discography/Liner';
import {
  filterAndSortLeaders,
  LEADER_FILTERS,
  LEADER_SORTS,
  leaderFilterLabel,
  type Leader,
  type LeaderFilter,
  type LeaderSort,
} from './compare-leaders';
import {
  matchDeckPreset,
  quickPairPresets,
  yearRange,
} from './compare-presets';
import { date, measured, sentence, yearOf } from './format';
import './compare.css';

type Which = 'earlier' | 'later';
type EraIssue = 'incomplete' | 'inverted' | null;
/** A deck's grooves: its era's top artists, eight at most. */
const GROOVES = 8;
const eraIssueOf = (from: string, to: string): EraIssue => {
  if (!isValidIsoDate(from) || !isValidIsoDate(to)) return 'incomplete';
  if (from > to) return 'inverted';
  return null;
};

/**
 * The era's top artists by its own rank, first first. The comparison lists
 * the artists that changed most, so an era's top artist may be missing:
 * only ranks the payload carries are drawn.
 */
const topOf = (leaders: Leader[], which: Which) => {
  const rank = (item: Leader) => item[`${which}_rank`];
  return leaders
    .filter((item) => {
      const r = rank(item);
      return r !== null && r <= GROOVES && item[which] > 0;
    })
    .sort((a, b) => rank(a)! - rank(b)!);
};
const pictureOf = (item: Leader) =>
  item.catalog?.overrides?.image === null
    ? null
    : (item.catalog?.image ?? null);

/**
 * Explore › Compare eras on twin turntables: each era plays its own record,
 * a groove per top artist as long as that artist's share of the era, under
 * the era's own date pickers and figures. The thread between them and the
 * artists that changed most follow.
 */
export function CompareEras({
  active,
  archive,
  query,
  seed,
  onPeriodsChange,
  onFilterChapter,
  onArtistJourney,
}: {
  active: boolean;
  archive?: RecordedSpan;
  query: string;
  /** Both periods, as handed over by a Discography record or URL. */
  seed?: ComparePeriods;
  onPeriodsChange?: (periods: ComparePeriods) => void;
  onFilterChapter?: (from: string, to: string) => void;
  onArtistJourney: (key: string) => void;
}) {
  const details = useEntityDetails();
  const openEntity = details?.openEntityDetails;
  const { reducedMotion } = useMotionPreference();
  const lastBound = archive?.last_day ?? null;
  const archiveYear = yearOf(lastBound);
  const last = date(lastBound);
  const id = useId();
  const sortId = `${id}-leader-sort`;
  const earlierFromRef = useRef<HTMLInputElement>(null);
  const laterFromRef = useRef<HTMLInputElement>(null);
  const leadersHeadingRef = useRef<HTMLDivElement>(null);
  const allFilterRef = useRef<HTMLButtonElement>(null);
  const fromInputRefs = { earlier: earlierFromRef, later: laterFromRef };
  const [swapped, setSwapped] = useState(false);
  const order: Which[] = swapped ? ['later', 'earlier'] : ['earlier', 'later'];
  const [showAll, setShowAll] = useState(false);
  const [leaderFilter, setLeaderFilter] = useState<LeaderFilter>('all');
  const [leaderSort, setLeaderSort] = useState<LeaderSort>('biggest_shift');
  const defaultPeriods = (): ComparePeriods => ({
    earlier_from: `${archiveYear - 1}-01-01`,
    earlier_to: `${archiveYear - 1}-12-31`,
    later_from: `${archiveYear}-01-01`,
    later_to: last || `${archiveYear}-12-31`,
  });
  const validSeed = isValidComparePeriods(seed) ? seed : null;
  const initialPeriods = (): ComparePeriods =>
    validSeed ?? readUrlCompare() ?? defaultPeriods();
  const [draftPeriods, setDraftPeriods] =
    useState<ComparePeriods>(initialPeriods);
  const [committedPeriods, setCommittedPeriods] =
    useState<ComparePeriods>(initialPeriods);
  const committedKey = comparePeriodsKey(committedPeriods);
  const [lastCommittedKey, setLastCommittedKey] = useState(committedKey);
  if (committedKey !== lastCommittedKey) {
    setLastCommittedKey(committedKey);
    setLeaderFilter('all');
    setShowAll(false);
  }
  const seedKey = comparePeriodsKey(validSeed);
  const [lastSeedKey, setLastSeedKey] = useState(seedKey);
  if (active && seedKey !== lastSeedKey) {
    setLastSeedKey(seedKey);
    const next = validSeed ?? defaultPeriods();
    if (committedKey !== comparePeriodsKey(next)) {
      setDraftPeriods(next);
      setCommittedPeriods(next);
    }
  }
  useEffect(() => {
    if (typeof window === 'undefined' || onPeriodsChange) return;
    const syncFromUrl = () => {
      const fromUrl = readUrlCompare();
      const next = fromUrl ?? {
        earlier_from: `${archiveYear - 1}-01-01`,
        earlier_to: `${archiveYear - 1}-12-31`,
        later_from: `${archiveYear}-01-01`,
        later_to: last || `${archiveYear}-12-31`,
      };
      setDraftPeriods(next);
      setCommittedPeriods(next);
    };
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, [onPeriodsChange, archiveYear, last]);
  const onPeriodsChangeRef = useRef(onPeriodsChange);
  useEffect(() => {
    onPeriodsChangeRef.current = onPeriodsChange;
  }, [onPeriodsChange]);
  const commitPeriods = (next: ComparePeriods) => {
    setCommittedPeriods(next);
    if (onPeriodsChange) onPeriodsChange(next);
    else writeUrlCompare(next, 'replace');
  };
  const updateImmediate = (next: ComparePeriods) => {
    setDraftPeriods(next);
    if (isValidComparePeriods(next)) {
      commitPeriods(next);
    }
  };
  const updateManualDraft = (next: ComparePeriods) => {
    setDraftPeriods(next);
  };
  const draftKey = comparePeriodsKey(draftPeriods);
  const flushDraft = () => {
    if (isValidComparePeriods(draftPeriods) && draftKey !== committedKey) {
      commitPeriods(draftPeriods);
    }
  };
  useEffect(() => {
    if (
      !active ||
      draftKey === committedKey ||
      !isValidComparePeriods(draftPeriods)
    ) {
      return;
    }
    const timer = setTimeout(() => {
      setCommittedPeriods(draftPeriods);
      if (onPeriodsChangeRef.current) onPeriodsChangeRef.current(draftPeriods);
      else writeUrlCompare(draftPeriods, 'replace');
    }, searchDelayMs);
    return () => clearTimeout(timer);
  }, [active, draftKey, committedKey, draftPeriods]);
  const eraIssues: Record<Which, EraIssue> = {
    earlier: eraIssueOf(draftPeriods.earlier_from, draftPeriods.earlier_to),
    later: eraIssueOf(draftPeriods.later_from, draftPeriods.later_to),
  };
  const compareQuery = new URLSearchParams(query);
  for (const [key, value] of Object.entries(committedPeriods))
    compareQuery.set(key, value);
  const validCommitted = isValidComparePeriods(committedPeriods);
  const comparison = useQuery({
    queryKey: ['explore-compare', compareQuery.toString()],
    queryFn: ({ signal }) =>
      api<EraSummary>('/api/explore/compare?' + compareQuery, { signal }),
    enabled: active && validCommitted,
    placeholderData: keepPreviousData,
  });
  const chaptersQuery = useQuery({
    queryKey: ['chapters'],
    queryFn: () => api<unknown>('/api/chapters'),
    enabled: active,
  });
  const years = yearChoices(archive);
  const chapters = orderPeriodChapters(parseChapters(chaptersQuery.data));
  const pairPresets = quickPairPresets(years, chapters, archive);
  const handlePresetChange = (which: Which, value: string) => {
    if (value.startsWith('year:')) {
      const year = Number(value.slice('year:'.length));
      if (!Number.isFinite(year)) return;
      const bounds = yearRange(year, archive);
      updateImmediate({
        ...draftPeriods,
        [`${which}_from`]: bounds.from,
        [`${which}_to`]: bounds.to,
      });
      return;
    }
    if (value.startsWith('chapter:')) {
      const chapterId = value.slice('chapter:'.length);
      const chapter = chapters.find((item) => item.id === chapterId);
      if (!chapter) return;
      updateImmediate({
        ...draftPeriods,
        [`${which}_from`]: chapter.from_day,
        [`${which}_to`]: chapter.to_day,
      });
    }
  };
  const root = useRef<HTMLElement>(null);
  const moment = useMoment('explore-compare', root, {
    ready: active && !!comparison.data,
  });
  const leaders = comparison.data?.leaders ?? [];
  const filteredLeaders = filterAndSortLeaders(
    leaders,
    leaderFilter,
    leaderSort,
  );
  const activeFilterLabel = leaderFilterLabel(leaderFilter);
  const selectLeaderFilter = (next: LeaderFilter) => {
    setLeaderFilter(next);
    setShowAll(false);
  };
  const toggleRelationshipFilter = (target: LeaderFilter) => {
    const next = leaderFilter === target ? 'all' : target;
    selectLeaderFilter(next);
    if (next !== 'all') {
      leadersHeadingRef.current?.scrollIntoView?.({
        block: 'start',
        behavior: reducedMotion ? 'auto' : 'smooth',
      });
    }
  };
  const resetLeaderFilter = () => {
    selectLeaderFilter('all');
    allFilterRef.current?.focus();
  };
  const openArtist = (item: Leader) =>
    openEntity
      ? openEntity({
          kind: 'artist',
          item: {
            key: item.key,
            name: item.name,
            catalog: item.catalog,
          },
        })
      : onArtistJourney(item.key);
  const maxCount = Math.max(
    1,
    ...leaders.map((item) => Math.max(item.earlier, item.later)),
  );
  const tops = {
    earlier: topOf(leaders, 'earlier'),
    later: topOf(leaders, 'later'),
  };
  const colorOf = (which: Which) => {
    const first = tops[which][0];
    // Without its number one, an era keeps a colour of its own: the two
    // eras still read apart.
    return first?.[`${which}_rank`] === 1
      ? identityColor(first.key)
      : which === 'earlier'
        ? 'var(--muted)'
        : 'var(--text)';
  };
  if (!active) return null;
  return (
    <>
      <QueryFeedback
        query={comparison}
        label="Reading your archive…"
        layout="table"
        enabled={validCommitted}
      />
      <section
        ref={root}
        className="duo"
        aria-labelledby="duo-title"
        data-moment={moment.state}
        style={
          {
            '--duo-earlier': colorOf('earlier'),
            '--duo-later': colorOf('later'),
          } as CSSProperties
        }
      >
        <div className="duo-head">
          <h2 id="duo-title" className="sr-only">
            Two eras, side by side.
          </h2>
          <p>
            Choose two date ranges. Each groove shows a top artist’s share of
            that era’s plays. Measured hours include only recorded listening
            time.
          </p>
          <div className="duo-lede">
            <Button aria-pressed={swapped} onClick={() => setSwapped(!swapped)}>
              <ArrowLeftRight aria-hidden size={16} />
              Swap sides
            </Button>
            {comparison.data && <MomentReplay moment={moment} />}
          </div>
          {pairPresets.length > 0 && (
            <div className="duo-presets">
              <Chips label="Quick era presets" className="is-segmented">
                {pairPresets.map((preset) => (
                  <Chip
                    key={preset.id}
                    selected={
                      comparePeriodsKey(draftPeriods) ===
                      comparePeriodsKey(preset.periods)
                    }
                    onClick={() => updateImmediate(preset.periods)}
                  >
                    {preset.label}
                  </Chip>
                ))}
              </Chips>
            </div>
          )}
        </div>
        <div className="duo-decks">
          {order.map((which) => {
            const era = comparison.data?.[which];
            const top = tops[which];
            const issue = eraIssues[which];
            const eraName = which === 'earlier' ? 'Earlier era' : 'Later era';
            const errorId = `${id}-${which}-error`;
            const draftPreset = matchDeckPreset(
              draftPeriods[`${which}_from`],
              draftPeriods[`${which}_to`],
              years,
              chapters,
              archive,
            );
            const eraPreset = era
              ? matchDeckPreset(era.from, era.to, years, chapters, archive)
              : null;
            // Named on top only when the era's own number one is listed.
            const lead = top[0]?.[`${which}_rank`] === 1 ? top[0] : undefined;
            return (
              <article
                key={which}
                className={`duo-deck duo-deck-${which}`}
                style={{ '--c': colorOf(which) } as CSSProperties}
              >
                <div className="duo-stage">
                  <Turntable
                    className="duo-tt"
                    label={
                      lead ? (
                        <ArtistThumbnail
                          alt=""
                          image={pictureOf(lead)}
                          name={lead.name}
                          artistKey={lead.key}
                          width="120px"
                        />
                      ) : top.length ? (
                        <span className="duo-label-plain" />
                      ) : undefined
                    }
                    grooves={top.map((item) => ({
                      share: era?.events ? item[which] / era.events : 0,
                      color: identityColor(item.key),
                    }))}
                    progress={1}
                    playing={top.length > 0}
                  />
                </div>
                <fieldset className={`explore-period explore-period-${which}`}>
                  <legend>{eraName}</legend>
                  <Field label="Preset" className="duo-period-preset">
                    <Select
                      value={draftPreset.value}
                      onChange={(event) =>
                        handlePresetChange(which, event.target.value)
                      }
                    >
                      {years.length > 0 && (
                        <optgroup label="Calendar years">
                          {years.map((choice) => (
                            <option
                              key={choice.year}
                              value={`year:${choice.year}`}
                            >
                              {choice.label}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {chapters.length > 0 && (
                        <optgroup label="Life chapters">
                          {chapters.map((chapter) => (
                            <option
                              key={chapter.id}
                              value={`chapter:${chapter.id}`}
                            >
                              {chapter.title}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <option value="custom" disabled>
                        Custom dates
                      </option>
                    </Select>
                  </Field>
                  <div className="explore-period-inputs">
                    <Field label="From">
                      <Input
                        ref={fromInputRefs[which]}
                        type="date"
                        value={draftPeriods[`${which}_from`]}
                        aria-invalid={issue !== null || undefined}
                        aria-describedby={issue !== null ? errorId : undefined}
                        onChange={(event) =>
                          updateManualDraft({
                            ...draftPeriods,
                            [`${which}_from`]: event.target.value,
                          })
                        }
                        onBlur={flushDraft}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') flushDraft();
                        }}
                      />
                    </Field>
                    <Field label="Through">
                      <Input
                        type="date"
                        value={draftPeriods[`${which}_to`]}
                        aria-invalid={issue !== null || undefined}
                        aria-describedby={issue !== null ? errorId : undefined}
                        onChange={(event) =>
                          updateManualDraft({
                            ...draftPeriods,
                            [`${which}_to`]: event.target.value,
                          })
                        }
                        onBlur={flushDraft}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') flushDraft();
                        }}
                      />
                    </Field>
                  </div>
                  {issue !== null && (
                    <div className="duo-period-validation">
                      <span
                        id={errorId}
                        role="alert"
                        className="duo-period-validation-text"
                      >
                        {issue === 'inverted'
                          ? `${eraName} start date must be on or before its end date.`
                          : `${eraName} needs both a start and end date.`}
                      </span>
                      {issue === 'inverted' && (
                        <DateSwapButton
                          className="duo-period-swap"
                          focusTargetRef={fromInputRefs[which]}
                          onSwap={() =>
                            updateImmediate({
                              ...draftPeriods,
                              [`${which}_from`]: draftPeriods[`${which}_to`],
                              [`${which}_to`]: draftPeriods[`${which}_from`],
                            })
                          }
                        >
                          Swap dates
                        </DateSwapButton>
                      )}
                    </div>
                  )}
                </fieldset>
                {era && (
                  <div className="duo-readout">
                    <span className="ui-kicker is-accent">
                      {which === 'later' ? 'LATER' : 'EARLIER'}
                      {eraPreset?.readoutLabel
                        ? ` · ${eraPreset.readoutLabel}`
                        : ''}{' '}
                      · {era.from} to {era.to}
                    </span>
                    <strong>
                      {number(era.events)} <small>events</small>
                    </strong>
                    <span>{measured(era.measured_ms)}</span>
                    <small>
                      {sentence(era.measured_events, 'event')} with measured
                      time · {sentence(era.active_days, 'recorded day')}
                    </small>
                    {(lead || onFilterChapter) && (
                      <div className="duo-readout-actions">
                        {lead && (
                          <span className="duo-readout-lead">
                            On top:{' '}
                            <button
                              type="button"
                              className="ui-button is-text duo-lead-link"
                              aria-label={`${lead.name}, top artist in ${eraName.toLowerCase()}`}
                              onClick={() => openArtist(lead)}
                            >
                              {lead.name}
                            </button>
                          </span>
                        )}
                        {onFilterChapter && (
                          <Button
                            variant="link"
                            className="duo-top-lists-link"
                            aria-label={`Open in Top lists for ${eraName.toLowerCase()}`}
                            onClick={() => onFilterChapter(era.from, era.to)}
                          >
                            Open in Top lists
                            <ArrowRight size={13} aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
        {comparison.data && (
          <>
            {comparison.data.relationship && (
              <div
                className="explore-relationship"
                aria-label="Artist overlap between eras"
              >
                <div className="explore-relationship-art" aria-hidden="true">
                  <span />
                  <span />
                </div>
                <div className="explore-relationship-main">
                  <span className="ui-kicker is-accent">
                    THE THREAD BETWEEN ERAS
                  </span>
                  <strong>
                    {comparison.data.relationship.overlap_percent}% artist
                    overlap
                  </strong>
                  <button
                    type="button"
                    className="explore-relationship-trigger"
                    aria-pressed={leaderFilter === 'shared'}
                    disabled={!leaders.length}
                    onClick={() => toggleRelationshipFilter('shared')}
                  >
                    {sentence(
                      comparison.data.relationship.shared_artists,
                      'artist',
                    )}{' '}
                    {comparison.data.relationship.shared_artists === 1
                      ? 'appears'
                      : 'appear'}{' '}
                    in both selections.
                  </button>
                </div>
                <div className="explore-relationship-detail">
                  <button
                    type="button"
                    className="explore-relationship-trigger explore-relationship-stat"
                    aria-pressed={leaderFilter === 'new'}
                    disabled={!leaders.length}
                    onClick={() => toggleRelationshipFilter('new')}
                  >
                    <strong>
                      {number(comparison.data.relationship.new_artists)}
                    </strong>{' '}
                    new in the later era
                  </button>
                  <button
                    type="button"
                    className="explore-relationship-trigger explore-relationship-stat"
                    aria-pressed={leaderFilter === 'earlier_only'}
                    disabled={!leaders.length}
                    onClick={() => toggleRelationshipFilter('earlier_only')}
                  >
                    <strong>
                      {number(comparison.data.relationship.past_artists)}
                    </strong>{' '}
                    only in the earlier era
                  </button>
                </div>
              </div>
            )}
            <div ref={leadersHeadingRef} className="explore-list-heading">
              <div>
                <span className="ui-kicker is-accent">ARTIST CONNECTIONS</span>
                <h3>Artists that changed most</h3>
              </div>
              <span>
                Earlier <ArrowRight size={14} aria-hidden="true" /> Later
              </span>
            </div>
            {leaders.length > 0 && (
              <div className="explore-leader-toolbar">
                <Chips
                  label="Filter artist shifts"
                  className="is-segmented explore-leader-filters"
                >
                  {LEADER_FILTERS.map((option) => (
                    <Chip
                      key={option.id}
                      ref={option.id === 'all' ? allFilterRef : undefined}
                      selected={leaderFilter === option.id}
                      onClick={() => selectLeaderFilter(option.id)}
                    >
                      {option.label}
                    </Chip>
                  ))}
                </Chips>
                <div className="explore-leader-sort-group">
                  <label htmlFor={sortId} className="explore-leader-sort-label">
                    <span>Sort</span>
                    <Select
                      id={sortId}
                      className="is-compact explore-leader-sort"
                      value={leaderSort}
                      onChange={(event) =>
                        setLeaderSort(event.target.value as LeaderSort)
                      }
                    >
                      {LEADER_SORTS.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.label}
                        </option>
                      ))}
                    </Select>
                  </label>
                  <span
                    className="explore-leader-count"
                    role="status"
                    aria-live="polite"
                  >
                    {leaderFilter === 'all'
                      ? sentence(leaders.length, 'top shift')
                      : `${number(filteredLeaders.length)} of ${number(leaders.length)} top shifts`}
                  </span>
                </div>
              </div>
            )}
            {leaders.length ? (
              filteredLeaders.length ? (
                <div className="explore-leader-grid">
                  {filteredLeaders
                    .slice(0, showAll ? undefined : 8)
                    .map((item) => (
                      <article
                        className="explore-leader"
                        key={item.key}
                        style={
                          { '--c': identityColor(item.key) } as CSSProperties
                        }
                      >
                        <Artwork
                          item={item.catalog}
                          name={item.name}
                          artistKey={item.key}
                        />
                        <div className="explore-leader-content">
                          <button
                            type="button"
                            className="ui-button is-text"
                            onClick={() => openArtist(item)}
                          >
                            {item.name}
                          </button>
                          <span className="explore-leader-rank">
                            Rank {item.earlier_rank ?? '—'}{' '}
                            <ArrowRight size={12} aria-hidden="true" />{' '}
                            {item.later_rank ?? '—'}
                          </span>
                          <div
                            className="explore-pair-bars"
                            aria-label={`${item.earlier} earlier and ${item.later} later events`}
                          >
                            <span
                              className="explore-bar-earlier"
                              style={{
                                width: `${(item.earlier / maxCount) * 100}%`,
                              }}
                            />
                            <span
                              className="explore-bar-later"
                              style={{
                                width: `${(item.later / maxCount) * 100}%`,
                              }}
                            />
                          </div>
                          <div className="explore-leader-footer">
                            <span className="explore-leader-counts">
                              {number(item.earlier)} earlier ·{' '}
                              {number(item.later)} later
                            </span>
                            <button
                              type="button"
                              className="text-button explore-journey-link"
                              aria-label={`Discovery journey for ${item.name}`}
                              onClick={() => onArtistJourney(item.key)}
                            >
                              Discovery journey{' '}
                              <ArrowRight size={12} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                        <span
                          className={`explore-change ${item.change >= 0 ? 'rise' : 'fall'}`}
                        >
                          {item.change >= 0 ? (
                            <TrendingUp size={15} aria-hidden="true" />
                          ) : (
                            <TrendingDown size={15} aria-hidden="true" />
                          )}
                          {item.change > 0 ? '+' : ''}
                          {number(item.change)}
                        </span>
                      </article>
                    ))}
                </div>
              ) : (
                <section className="ui-empty is-inset explore-leader-empty">
                  <h4>
                    No {activeFilterLabel.toLowerCase()} artists in the top{' '}
                    {number(leaders.length)} shifts
                  </h4>
                  <p>
                    This list shows up to the {number(leaders.length)} artists
                    with the largest play-count changes between these eras.
                  </p>
                  <Button onClick={resetLeaderFilter}>Reset filter</Button>
                </section>
              )
            ) : (
              <p>No recorded events in either era.</p>
            )}
            {filteredLeaders.length > 8 && (
              <button
                className="explore-more"
                onClick={() => setShowAll(!showAll)}
              >
                {showAll
                  ? 'Show fewer artists'
                  : `Show all ${filteredLeaders.length} artists`}
              </button>
            )}
            {!!leaders.length && (
              <p className="explore-footnote">
                Select an artist to inspect listening details, or open their
                discovery journey. The two bars show recorded events, not
                listening duration.
              </p>
            )}
          </>
        )}
      </section>
    </>
  );
}
