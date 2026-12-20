import { identityColor } from '../motion/identityColor';
import { calendarJourney } from '../motion/journey';
import { QueryFeedback } from '../QueryFeedback';
import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, CalendarHeart, ChevronLeft, Search } from 'lucide-react';
import { number } from '../../api';
import { navigation } from '../../navigation';
import { useDebouncedValue, useRetainedQuery } from '../../retained-query';
import { Artwork } from '../Artwork';
import {
  Button,
  EmptySelectionState,
  diagnoseEmptySelection,
  filtersFromQuery,
  type FilterRecoveryActions,
} from '../ui';
import type { RecordedSpan } from '../filters/period-years';
import { useEntityDetails } from '../entity-details-context';
import type { EntityDetailTarget } from '../EntityDetailsDialog';
import type { Journey, JourneyChoice } from '../../shared/explore';
import type { Filters } from '../../shared/types';
import { ArtworkLookup } from './ArtworkLookup';
import { measured } from './format';

type Journeys = { choices: JourneyChoice[]; journey: Journey | null };

const journeysCapabilities = navigation
  .find((item) => item.id === 'explore')!
  .sections.find((item) => item.id === 'journeys')!.view.filters;

export function DiscoveryJourneys({
  active,
  query,
  filters,
  archive,
  recovery,
  selectedKey,
  onSelectKey,
  returnLabel,
  onReturn,
  onOpenEntity,
}: {
  active: boolean;
  query: string;
  filters?: Filters;
  archive?: RecordedSpan;
  recovery?: FilterRecoveryActions;
  selectedKey: string;
  onSelectKey: (key: string) => void;
  returnLabel?: string;
  onReturn?: () => void;
  onOpenEntity?: (target: EntityDetailTarget) => void;
}) {
  const details = useEntityDetails();
  const openEntity = onOpenEntity ?? details?.openEntityDetails;
  const [journeySearch, setJourneySearch] = useState('');
  const debouncedSearch = useDebouncedValue(journeySearch.trim());
  const [searchForKey, setSearchForKey] = useState(debouncedSearch);
  const activeKey = searchForKey === debouncedSearch ? selectedKey : '';
  useEffect(() => {
    if (selectedKey && searchForKey !== debouncedSearch) onSelectKey('');
  }, [selectedKey, searchForKey, debouncedSearch, onSelectKey]);
  const selectArtist = (key: string) => {
    setSearchForKey(debouncedSearch);
    onSelectKey(key);
  };
  const journeyQuery = new URLSearchParams(query);
  if (activeKey) journeyQuery.set('key', activeKey);
  if (debouncedSearch) journeyQuery.set('search', debouncedSearch);
  const journeys = useRetainedQuery<Journeys>({
    queryKey: ['explore-journeys', journeyQuery.toString()],
    path: '/api/explore/journeys?' + journeyQuery,
    enabled: active,
  });
  const journey = journeys.data?.journey;
  const activeFilters = filters ?? filtersFromQuery(query);
  const isEmpty = Boolean(
    journeys.data && !journeys.isPlaceholderData && !journey,
  );
  const searchDiagnostics =
    isEmpty && debouncedSearch
      ? diagnoseEmptySelection({
          filters: activeFilters,
          capabilities: journeysCapabilities,
          archive,
        })
      : null;
  const months = useMemo(
    () => calendarJourney(journey?.months ?? []),
    [journey],
  );
  const maximum = Math.max(1, ...months.map((month) => month.events));
  const [selectedMonth, setSelectedMonth] = useState<{
    key: string;
    month: string;
  } | null>(null);
  const selectedIndex =
    selectedMonth?.key === journey?.key
      ? Math.max(
          0,
          months.findIndex((month) => month.month === selectedMonth?.month),
        )
      : 0;
  const selected = months[selectedIndex];
  if (!active) return null;
  return (
    <section className="ui-panel ui-section-body is-tool explore-journeys">
      {returnLabel && onReturn && (
        <div className="explore-return-bar">
          <Button
            variant="quiet"
            size="compact"
            className="explore-return-button"
            onClick={onReturn}
          >
            <ChevronLeft size={15} aria-hidden="true" />
            <span>Back to {returnLabel}</span>
          </Button>
        </div>
      )}
      <header className="ui-panel-tool-head">
        <h2 className="sr-only">Discovery journeys</h2>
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
              onChange={(event) => selectArtist(event.target.value)}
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
      <QueryFeedback
        query={journeys}
        label="Reading your archive…"
        layout="chart"
      />
      <div
        className="query-results explore-journey-results"
        aria-busy={journeys.isPlaceholderData}
      >
        {!!journeys.data?.choices.length && (
          <div className="explore-artist-strip" aria-label="Artist choices">
            {journeys.data.choices.slice(0, 6).map((item) => (
              <button
                className={journey?.key === item.key ? 'selected' : ''}
                key={item.key}
                onClick={() => selectArtist(item.key)}
                aria-pressed={journey?.key === item.key}
              >
                <Artwork
                  item={item.catalog}
                  name={item.name}
                  artistKey={item.key}
                  linked={false}
                />
                <span>{item.name}</span>
              </button>
            ))}
          </div>
        )}
        {isEmpty &&
          (debouncedSearch ? (
            <section className="ui-empty is-inset">
              <Search size={30} aria-hidden="true" />
              <h3>No artists match “{debouncedSearch}”</h3>
              <p>
                {searchDiagnostics?.contentNarrowed
                  ? 'No recorded artists match your search for the active Content filter. Clear the search or broaden your content filter.'
                  : 'No recorded artists match your search. Try a different name or clear the search.'}
              </p>
              <div className="ui-empty-selection-actions">
                <Button variant="primary" onClick={() => setJourneySearch('')}>
                  Clear search
                </Button>
                {searchDiagnostics?.contentNarrowed &&
                  (recovery?.onShowAllMusic ? (
                    <Button
                      variant="secondary"
                      onClick={recovery.onShowAllMusic}
                    >
                      Show all music
                    </Button>
                  ) : (
                    recovery?.onResetFilters && (
                      <Button
                        variant="secondary"
                        onClick={recovery.onResetFilters}
                      >
                        Reset filters
                      </Button>
                    )
                  ))}
              </div>
            </section>
          ) : (
            <EmptySelectionState
              variant="inset"
              icon={<Search size={30} aria-hidden="true" />}
              headingLevel={3}
              title="No artists in this selection"
              filters={activeFilters}
              capabilities={journeysCapabilities}
              archive={archive}
              recovery={recovery}
            />
          ))}
        {journey && (
          <>
            <div className="explore-journey-hero">
              <div className="explore-journey-portrait">
                <Artwork
                  item={journey.catalog}
                  name={journey.name}
                  artistKey={journey.key}
                />
                {!journey.catalog?.image && (
                  <ArtworkLookup
                    kind="artist"
                    id={journey.catalog?.id ?? null}
                  />
                )}
              </div>
              <div>
                <span className="ui-kicker is-accent">A LISTENING HISTORY</span>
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
                {openEntity && (
                  <div className="explore-journey-hero-actions">
                    <Button
                      variant="secondary"
                      size="compact"
                      onClick={() =>
                        openEntity({
                          kind: 'artist',
                          item: {
                            key: journey.key,
                            name: journey.name,
                            catalog: journey.catalog,
                          },
                        })
                      }
                    >
                      Artist details
                    </Button>
                  </div>
                )}
              </div>
            </div>
            <h3>{journey?.name} · recorded monthly events</h3>
            <svg
              className="journey-story"
              viewBox="0 0 720 180"
              role="img"
              aria-label="Monthly recorded events, including months with no recorded artist events"
            >
              {months.map((month, index) => (
                <rect
                  key={month.month}
                  style={{ fill: identityColor(journey?.key ?? '') }}
                  x={(index * 720) / months.length}
                  y={150 - (month.events / maximum) * 140}
                  width={Math.max(0.5, 720 / months.length - 1)}
                  height={(month.events / maximum) * 140}
                >
                  <title>
                    {month.month}: {month.events} events
                  </title>
                </rect>
              ))}
              <line
                x1={((selectedIndex + 0.5) * 720) / Math.max(1, months.length)}
                x2={((selectedIndex + 0.5) * 720) / Math.max(1, months.length)}
                y1="0"
                y2="155"
              />
              <text x="0" y="177">
                {months[0]?.month}
              </text>
              <text x="720" y="177" textAnchor="end">
                {months.at(-1)?.month}
              </text>
            </svg>
            <label className="journey-scrubber">
              Month
              <input
                type="range"
                aria-label="Month"
                min={0}
                max={Math.max(0, months.length - 1)}
                step={1}
                value={selectedIndex}
                disabled={months.length < 2}
                aria-valuetext={selected?.month}
                onChange={(event) => {
                  const month = months[Number(event.target.value)];
                  if (month && journey)
                    setSelectedMonth({ key: journey.key, month: month.month });
                }}
              />
              <span>{selected?.month}</span>
            </label>
            <p>
              {selected?.month}: {number(selected?.events ?? 0)} recorded
              events.
              {selected?.events === 0 &&
                ' No artist events recorded; archive completeness unknown.'}
              {selected?.month === journey?.first_day.slice(0, 7) &&
                ` First recorded event: ${journey.first_day}.`}
              {selected?.events === maximum &&
                ` Strongest recorded month (${maximum} events; ties possible).`}
              {journey?.returns
                .filter((item) => item.day.startsWith(selected?.month ?? '!'))
                .map(
                  (item) =>
                    ` Return on ${item.day}, ${item.days_away} days since the previous recorded event.`,
                )
                .join('')}
            </p>
            <div className="explore-list-heading">
              <div>
                <span className="ui-kicker is-accent">THE COMEBACKS</span>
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
              Months without artist events remain visible; archive completeness
              is unknown. A gap in the archive may create a longer apparent
              pause.
            </p>
          </>
        )}
      </div>
    </section>
  );
}
