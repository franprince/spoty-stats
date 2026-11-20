import { QueryFeedback } from '../QueryFeedback';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, TrendingDown, TrendingUp } from 'lucide-react';
import { api, number } from '../../api';
import { Artwork } from '../Artwork';
import type { DashboardReport } from '../../shared/types';
import type { EraSummary } from '../../shared/explore';
import type { ComparePeriods } from './discography/Liner';
import { date, measured, sentence, yearOf } from './format';

export function CompareEras({
  active,
  report,
  query,
  seed,
  onArtistJourney,
}: {
  active: boolean;
  report: DashboardReport;
  query: string;
  /** Both periods, as handed over by a Discography record. */
  seed?: ComparePeriods;
  onArtistJourney: (key: string) => void;
}) {
  const archiveYear = yearOf(report.coverage.last);
  const last = date(report.coverage.last);
  const [showAll, setShowAll] = useState(false);
  const [periods, setPeriods] = useState<ComparePeriods>(
    () =>
      seed ?? {
        earlier_from: `${archiveYear - 1}-01-01`,
        earlier_to: `${archiveYear - 1}-12-31`,
        later_from: `${archiveYear}-01-01`,
        later_to: last || `${archiveYear}-12-31`,
      },
  );
  const compareQuery = new URLSearchParams(query);
  for (const [key, value] of Object.entries(periods))
    compareQuery.set(key, value);
  const validPeriods =
    Object.entries(periods).every(([, value]) =>
      /^\d{4}-\d{2}-\d{2}$/.test(value),
    ) &&
    periods.earlier_from <= periods.earlier_to &&
    periods.later_from <= periods.later_to;
  const comparison = useQuery({
    queryKey: ['explore-compare', compareQuery.toString()],
    queryFn: () => api<EraSummary>('/api/explore/compare?' + compareQuery),
    enabled: active && validPeriods,
  });
  const leaders = comparison.data?.leaders ?? [];
  const maxCount = Math.max(
    1,
    ...leaders.map((item) => Math.max(item.earlier, item.later)),
  );
  if (!active) return null;
  return (
    <>
      <QueryFeedback
        query={comparison}
        label="Reading your archive…"
        layout="table"
        enabled={validPeriods}
      />
      <section className="panel explore-panel explore-compare">
        <header className="explore-panel-heading">
          <span className="explore-kicker">01 / THEN & NOW</span>
          <h2>Two eras, one listening story.</h2>
          <p>
            Choose inclusive local dates to see which artists stayed with you
            and which ones defined a new chapter. Measured hours include only
            source supplied listening time.
          </p>
        </header>
        <div className="explore-periods">
          {(['earlier', 'later'] as const).map((which) => (
            <fieldset
              key={which}
              className={`explore-period explore-period-${which}`}
            >
              <legend>
                {which === 'earlier' ? 'Earlier era' : 'Later era'}
              </legend>
              <div className="explore-period-inputs">
                <label>
                  From{' '}
                  <input
                    type="date"
                    value={periods[`${which}_from`]}
                    onChange={(event) =>
                      setPeriods({
                        ...periods,
                        [`${which}_from`]: event.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  Through{' '}
                  <input
                    type="date"
                    value={periods[`${which}_to`]}
                    onChange={(event) =>
                      setPeriods({
                        ...periods,
                        [`${which}_to`]: event.target.value,
                      })
                    }
                  />
                </label>
              </div>
            </fieldset>
          ))}
        </div>
        {!validPeriods && (
          <p role="alert">Choose valid start and end dates for both eras.</p>
        )}
        {comparison.data && (
          <>
            <div className="explore-summary explore-era-summary">
              {[comparison.data.earlier, comparison.data.later].map(
                (era, index) => (
                  <article
                    key={index}
                    className={index ? 'era-later' : 'era-earlier'}
                  >
                    <span className="explore-card-label">
                      {index ? 'LATER' : 'EARLIER'} · {era.from} to {era.to}
                    </span>
                    <strong>
                      {number(era.events)} <small>events</small>
                    </strong>
                    <span>{measured(era.measured_ms)}</span>
                    <small>
                      {sentence(era.measured_events, 'event')} with measured
                      time · {sentence(era.active_days, 'recorded day')}
                    </small>
                  </article>
                ),
              )}
            </div>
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
                  <span className="explore-card-label">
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
                <span className="explore-kicker">ARTIST CONNECTIONS</span>
                <h3>Artists that changed most</h3>
              </div>
              <span>
                Earlier <ArrowRight size={14} aria-hidden="true" /> Later
              </span>
            </div>
            {leaders.length ? (
              <div className="explore-leader-grid">
                {leaders.slice(0, showAll ? undefined : 8).map((item) => (
                  <article className="explore-leader" key={item.key}>
                    <Artwork item={item.catalog} name={item.name} artist />
                    <div className="explore-leader-content">
                      <button
                        className="name-button"
                        onClick={() => onArtistJourney(item.key)}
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
                      <span className="explore-leader-counts">
                        {number(item.earlier)} earlier · {number(item.later)}{' '}
                        later
                      </span>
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
                Select an artist to follow their full discovery journey. The two
                bars show recorded events, not listening duration.
              </p>
            )}
          </>
        )}
      </section>
    </>
  );
}
