import { QueryFeedback } from '../QueryFeedback';
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowRight, TrendingDown, TrendingUp } from 'lucide-react';
import { api, number } from '../../api';
import { isValidIsoDate } from '../../shared/calendar';
import { isValidComparePeriods, parseComparePeriods } from '../../navigation';
import { Artwork } from '../Artwork';
import { ArtistThumbnail } from '../artwork/ArtistArt';
import { Button } from '../ui';
import { ArrowLeftRight } from 'lucide-react';
import { useEntityDetails } from '../entity-details-context';
import type { EntityDetailTarget } from '../EntityDetailsDialog';
import { identityColor } from '../motion/identityColor';
import { MomentReplay } from '../motion/MomentReplay';
import { Turntable } from '../motion/Turntable';
import { useMoment } from '../motion/useMoment';
import type { RecordedSpan } from '../filters/period-years';
import type { EraSummary } from '../../shared/explore';
import type { ComparePeriods } from './discography/Liner';
import { date, measured, sentence, yearOf } from './format';
import './compare.css';

type Which = 'earlier' | 'later';
type EraIssue = 'incomplete' | 'inverted' | null;
type Leader = EraSummary['leaders'][number];
/** A deck's grooves: its era's top artists, eight at most. */
const GROOVES = 8;
const eraIssueOf = (from: string, to: string): EraIssue => {
  if (!isValidIsoDate(from) || !isValidIsoDate(to)) return 'incomplete';
  if (from > to) return 'inverted';
  return null;
};

const validComparePeriods = (periods: ComparePeriods) =>
  isValidComparePeriods(periods);

const comparePeriodsKey = (periods: ComparePeriods | null | undefined) =>
  periods
    ? `${periods.earlier_from}|${periods.earlier_to}|${periods.later_from}|${periods.later_to}`
    : '';

const readUrlCompare = () =>
  typeof window === 'undefined'
    ? null
    : parseComparePeriods(new URLSearchParams(window.location.search));

const replaceUrlCompare = (periods: ComparePeriods) => {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  params.set('earlier_from', periods.earlier_from);
  params.set('earlier_to', periods.earlier_to);
  params.set('later_from', periods.later_from);
  params.set('later_to', periods.later_to);
  const nextUrl = '?' + params.toString();
  if (nextUrl !== window.location.search)
    window.history.replaceState(null, '', nextUrl);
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
  onArtistJourney,
  onOpenEntity,
}: {
  active: boolean;
  archive?: RecordedSpan;
  query: string;
  /** Both periods, as handed over by a Discography record or URL. */
  seed?: ComparePeriods;
  onPeriodsChange?: (periods: ComparePeriods) => void;
  onArtistJourney: (key: string) => void;
  onOpenEntity?: (target: EntityDetailTarget) => void;
}) {
  const details = useEntityDetails();
  const openEntity = onOpenEntity ?? details?.openEntityDetails;
  const lastBound = archive?.last_day ?? null;
  const archiveYear = yearOf(lastBound);
  const last = date(lastBound);
  const id = useId();
  const [swapped, setSwapped] = useState(false);
  const order: Which[] = swapped ? ['later', 'earlier'] : ['earlier', 'later'];
  const [showAll, setShowAll] = useState(false);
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
  const seedKey = comparePeriodsKey(validSeed);
  const [lastSeedKey, setLastSeedKey] = useState(seedKey);
  if (active && seedKey !== lastSeedKey) {
    setLastSeedKey(seedKey);
    const next = validSeed ?? defaultPeriods();
    if (comparePeriodsKey(committedPeriods) !== comparePeriodsKey(next)) {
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
  const updateDraft = (next: ComparePeriods) => {
    setDraftPeriods(next);
    if (validComparePeriods(next)) {
      setCommittedPeriods(next);
      if (onPeriodsChange) onPeriodsChange(next);
      else replaceUrlCompare(next);
    }
  };
  const eraIssues: Record<Which, EraIssue> = {
    earlier: eraIssueOf(draftPeriods.earlier_from, draftPeriods.earlier_to),
    later: eraIssueOf(draftPeriods.later_from, draftPeriods.later_to),
  };
  const compareQuery = new URLSearchParams(query);
  for (const [key, value] of Object.entries(committedPeriods))
    compareQuery.set(key, value);
  const validCommitted = validComparePeriods(committedPeriods);
  const comparison = useQuery({
    queryKey: ['explore-compare', compareQuery.toString()],
    queryFn: () => api<EraSummary>('/api/explore/compare?' + compareQuery),
    enabled: active && validCommitted,
    placeholderData: keepPreviousData,
  });
  const root = useRef<HTMLElement>(null);
  const moment = useMoment('explore-compare', root, {
    ready: active && !!comparison.data,
  });
  const leaders = comparison.data?.leaders ?? [];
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
        </div>
        <div className="duo-decks">
          {order.map((which) => {
            const era = comparison.data?.[which];
            const top = tops[which];
            const issue = eraIssues[which];
            const eraName = which === 'earlier' ? 'Earlier era' : 'Later era';
            const errorId = `${id}-${which}-error`;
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
                  <div className="explore-period-inputs">
                    <label>
                      From{' '}
                      <input
                        className="duo-period-input"
                        type="date"
                        value={draftPeriods[`${which}_from`]}
                        aria-invalid={issue !== null || undefined}
                        aria-describedby={issue !== null ? errorId : undefined}
                        onChange={(event) =>
                          updateDraft({
                            ...draftPeriods,
                            [`${which}_from`]: event.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      Through{' '}
                      <input
                        className="duo-period-input"
                        type="date"
                        value={draftPeriods[`${which}_to`]}
                        aria-invalid={issue !== null || undefined}
                        aria-describedby={issue !== null ? errorId : undefined}
                        onChange={(event) =>
                          updateDraft({
                            ...draftPeriods,
                            [`${which}_to`]: event.target.value,
                          })
                        }
                      />
                    </label>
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
                        <Button
                          type="button"
                          size="compact"
                          className="duo-period-swap"
                          onClick={() =>
                            updateDraft({
                              ...draftPeriods,
                              [`${which}_from`]: draftPeriods[`${which}_to`],
                              [`${which}_to`]: draftPeriods[`${which}_from`],
                            })
                          }
                        >
                          Swap dates
                        </Button>
                      )}
                    </div>
                  )}
                </fieldset>
                {era && (
                  <div className="duo-readout">
                    <span className="ui-kicker is-accent">
                      {which === 'later' ? 'LATER' : 'EARLIER'} · {era.from} to{' '}
                      {era.to}
                    </span>
                    <strong>
                      {number(era.events)} <small>events</small>
                    </strong>
                    <span>{measured(era.measured_ms)}</span>
                    <small>
                      {sentence(era.measured_events, 'event')} with measured
                      time · {sentence(era.active_days, 'recorded day')}
                    </small>
                    {lead && (
                      <small>
                        On top: <b>{lead.name}</b>
                      </small>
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
                  <p>
                    {sentence(
                      comparison.data.relationship.shared_artists,
                      'artist',
                    )}{' '}
                    {comparison.data.relationship.shared_artists === 1
                      ? 'appears'
                      : 'appear'}{' '}
                    in both selections.
                  </p>
                </div>
                <div className="explore-relationship-detail">
                  <span>
                    <strong>
                      {number(comparison.data.relationship.new_artists)}
                    </strong>{' '}
                    new in the later era
                  </span>
                  <span>
                    <strong>
                      {number(comparison.data.relationship.past_artists)}
                    </strong>{' '}
                    only in the earlier era
                  </span>
                </div>
              </div>
            )}
            <div className="explore-list-heading">
              <div>
                <span className="ui-kicker is-accent">ARTIST CONNECTIONS</span>
                <h3>Artists that changed most</h3>
              </div>
              <span>
                Earlier <ArrowRight size={14} aria-hidden="true" /> Later
              </span>
            </div>
            {leaders.length ? (
              <div className="explore-leader-grid">
                {leaders.slice(0, showAll ? undefined : 8).map((item) => (
                  <article
                    className="explore-leader"
                    key={item.key}
                    style={{ '--c': identityColor(item.key) } as CSSProperties}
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
                        onClick={() =>
                          openEntity
                            ? openEntity({
                                kind: 'artist',
                                item: {
                                  key: item.key,
                                  name: item.name,
                                  catalog: item.catalog,
                                },
                              })
                            : onArtistJourney(item.key)
                        }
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
                          {number(item.earlier)} earlier · {number(item.later)}{' '}
                          later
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
              <p>No recorded events in either era.</p>
            )}
            {leaders.length > 8 && (
              <button
                className="explore-more"
                onClick={() => setShowAll(!showAll)}
              >
                {showAll
                  ? 'Show fewer artists'
                  : `Show all ${leaders.length} artists`}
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
