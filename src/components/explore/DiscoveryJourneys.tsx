import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CalendarHeart, Search } from 'lucide-react';
import { api, number } from '../../api';
import { Artwork } from '../Artwork';
import type { Journey, JourneyChoice } from '../../shared/explore';
import { ArtworkLookup } from './ArtworkLookup';
import { measured } from './format';

type Journeys = { choices: JourneyChoice[]; journey: Journey | null };

export function DiscoveryJourneys({
  active,
  query,
  selectedKey,
  onSelectKey,
}: {
  active: boolean;
  query: string;
  selectedKey: string;
  onSelectKey: (key: string) => void;
}) {
  const [journeySearch, setJourneySearch] = useState('');
  const journeyQuery = new URLSearchParams(query);
  if (selectedKey) journeyQuery.set('key', selectedKey);
  if (journeySearch) journeyQuery.set('search', journeySearch);
  const journeys = useQuery({
    queryKey: ['explore-journeys', journeyQuery.toString()],
    queryFn: () => api<Journeys>('/api/explore/journeys?' + journeyQuery),
    enabled: active,
  });
  const journey = journeys.data?.journey;
  const maxMonth = Math.max(
    1,
    ...(journey?.months ?? []).map((month) => month.events),
  );
  if (!active) return null;
  return (
    <>
      {journeys.error && (
        <p className="error" role="alert">
          {journeys.error.message}
        </p>
      )}
      {journeys.isPending && <p role="status">Reading your archive…</p>}
      <section className="panel explore-panel explore-journeys">
        <header className="explore-panel-heading">
          <span className="explore-kicker">05 / ARTIST STORIES</span>
          <h2>Discovery journeys</h2>
          <p>
            Trace an artist from their first counted appearance through active
            months and returns after 30 days away. This follows full history for
            the selected content type.
          </p>
        </header>
        <div className="explore-journey-controls">
          <label className="explore-search-label">
            Find an artist
            <span>
              <Search size={17} aria-hidden="true" />
              <input
                value={journeySearch}
                onChange={(event) => {
                  setJourneySearch(event.target.value);
                  onSelectKey('');
                }}
                placeholder="Search recorded artists"
              />
            </span>
          </label>
          {!!journeys.data?.choices.length && (
            <label>
              Artist
              <select
                value={journey?.key ?? ''}
                onChange={(event) => onSelectKey(event.target.value)}
              >
                {journeys.data.choices.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.name} · {number(item.events)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {!!journeys.data?.choices.length && (
          <div className="explore-artist-strip" aria-label="Artist choices">
            {journeys.data.choices.slice(0, 6).map((item) => (
              <button
                className={journey?.key === item.key ? 'selected' : ''}
                key={item.key}
                onClick={() => onSelectKey(item.key)}
                aria-pressed={journey?.key === item.key}
              >
                <Artwork
                  item={item.catalog}
                  name={item.name}
                  artist
                  linked={false}
                />
                <span>{item.name}</span>
              </button>
            ))}
          </div>
        )}
        {journeys.data && !journey && (
          <div className="explore-empty">
            <Search size={30} aria-hidden="true" />
            <h3>No artists in this selection.</h3>
            <p>Try a different name or content filter.</p>
          </div>
        )}
        {journey && (
          <>
            <div className="explore-journey-hero">
              <div className="explore-journey-portrait">
                <Artwork item={journey.catalog} name={journey.name} artist />
                {!journey.catalog?.image && (
                  <ArtworkLookup
                    kind="artist"
                    id={journey.catalog?.id ?? null}
                  />
                )}
              </div>
              <div>
                <span className="explore-card-label">A LISTENING HISTORY</span>
                <h3>{journey.name}</h3>
                <p>
                  <strong>{journey.first_day}</strong>
                  <ArrowRight size={15} aria-hidden="true" />
                  <strong>{journey.last_day}</strong>
                </p>
                <span>
                  {number(journey.events)} recorded events ·{' '}
                  {measured(journey.measured_ms)}
                </span>
              </div>
            </div>
            <div className="explore-list-heading">
              <div>
                <span className="explore-kicker">THE RHYTHM OF AN ARTIST</span>
                <h3>Recorded months</h3>
              </div>
              <span>{journey.months.length} active months</span>
            </div>
            <div
              className="explore-journey-chart"
              aria-label="Recorded events by month"
            >
              {journey.months.map((item) => (
                <div
                  className="explore-journey-month"
                  key={item.month}
                  aria-label={`${item.month}: ${number(item.events)} events`}
                >
                  <strong>{number(item.events)}</strong>
                  <div className="explore-journey-bar-track">
                    <span
                      style={{
                        height: `${Math.max(8, (item.events / maxMonth) * 100)}%`,
                      }}
                    />
                  </div>
                  <small>{item.month}</small>
                </div>
              ))}
            </div>
            <div className="explore-list-heading">
              <div>
                <span className="explore-kicker">THE COMEBACKS</span>
                <h3>Returns after a pause</h3>
              </div>
              <span>
                <CalendarHeart size={16} aria-hidden="true" />{' '}
                {journey.returns.length} shown
              </span>
            </div>
            {journey.returns.length ? (
              <div className="explore-return-grid">
                {journey.returns.map((item) => (
                  <div key={item.day}>
                    <strong>{number(item.days_away)} days</strong>
                    <span>away before {item.day}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="explore-footnote">
                No 30-day return in the recorded history yet.
              </p>
            )}
            <p className="explore-footnote">
              Months without records are omitted. A gap in the archive may also
              create a longer apparent pause.
            </p>
          </>
        )}
      </section>
    </>
  );
}
