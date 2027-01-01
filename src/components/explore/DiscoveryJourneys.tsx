import { identityColor } from '../motion/identityColor';
import { calendarJourney } from '../motion/journey';
import { QueryFeedback } from '../QueryFeedback';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { ArrowRight, CalendarHeart, ChevronLeft, Search } from 'lucide-react';
import { number } from '../../api';
import { navigation, writeUrlParam } from '../../navigation';
import { useDebouncedValue, useRetainedQuery } from '../../retained-query';
import { Artwork } from '../Artwork';
import {
  Button,
  EmptySearchState,
  EmptySelectionState,
  Field,
  SearchField,
  Select,
  filtersFromQuery,
  type ActiveFilteredViewProps,
} from '../ui';
import { useEntityDetails } from '../entity-details-context';
import type { Journey, JourneyChoice } from '../../shared/explore';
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
  onSearchChange,
  returnLabel,
  onReturn,
}: ActiveFilteredViewProps & {
  selectedKey: string;
  onSelectKey: (key: string) => void;
  onSearchChange?: (search: string) => void;
  returnLabel?: string;
  onReturn?: () => void;
}) {
  const details = useEntityDetails();
  const openEntity = details?.openEntityDetails;
  const picksLabelId = useId();
  const [journeySearch, setJourneySearch] = useState('');
  const debouncedSearch = useDebouncedValue(journeySearch.trim());
  const [searchForKey, setSearchForKey] = useState(debouncedSearch);
  const [prevSelectedKey, setPrevSelectedKey] = useState(selectedKey);
  if (selectedKey !== prevSelectedKey) {
    setPrevSelectedKey(selectedKey);
    setSearchForKey(debouncedSearch);
  }
  const activeKey = searchForKey === debouncedSearch ? selectedKey : '';
  useEffect(() => {
    onSearchChange?.(debouncedSearch);
  }, [debouncedSearch, onSearchChange]);
  useEffect(() => {
    if (selectedKey && searchForKey !== debouncedSearch) onSelectKey('');
  }, [selectedKey, searchForKey, debouncedSearch, onSelectKey]);
  const selectArtist = (key: string) => {
    setSearchForKey(debouncedSearch);
    onSelectKey(key);
    writeUrlParam('artist', key, 'replace');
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
  const months = useMemo(
    () => calendarJourney(journey?.months ?? []),
    [journey],
  );
  const maximum = Math.max(1, ...months.map((month) => month.events));
  const [selectedMonth, setSelectedMonth] = useState<{
    key: string;
    month: string;
  } | null>(null);
  const scrubbingRef = useRef<{
    active: boolean;
    pointerId: number | undefined;
  }>({ active: false, pointerId: undefined });
  const selectedIndex =
    selectedMonth?.key === journey?.key
      ? Math.max(
          0,
          months.findIndex((month) => month.month === selectedMonth?.month),
        )
      : 0;
  const selected = months[selectedIndex];
  const selectMonthFromPointer = (event: PointerEvent<SVGSVGElement>) => {
    if (!journey || months.length === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const scale =
      rect.height > 0
        ? Math.min(rect.width / 720, rect.height / 180)
        : rect.width / 720;
    const plotWidth = 720 * scale;
    const plotLeft = rect.left + (rect.width - plotWidth) / 2;
    const index =
      months.length === 1
        ? 0
        : Math.min(
            months.length - 1,
            Math.floor(
              Math.max(0, Math.min(1, (event.clientX - plotLeft) / plotWidth)) *
                months.length,
            ),
          );
    const month = months[index];
    if (month) setSelectedMonth({ key: journey.key, month: month.month });
  };
  const handleChartPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (!journey || months.length === 0) return;
    scrubbingRef.current = { active: true, pointerId: event.pointerId };
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // Synthetic pointer events without an active pointer id cannot be captured.
    }
    selectMonthFromPointer(event);
  };
  const handleChartPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (
      !scrubbingRef.current.active ||
      scrubbingRef.current.pointerId !== event.pointerId
    )
      return;
    selectMonthFromPointer(event);
  };
  const handleChartPointerEnd = (event: PointerEvent<SVGSVGElement>) => {
    if (
      !scrubbingRef.current.active ||
      scrubbingRef.current.pointerId !== event.pointerId
    )
      return;
    scrubbingRef.current = { active: false, pointerId: undefined };
    try {
      if (event.currentTarget.hasPointerCapture?.(event.pointerId))
        event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // Ignore release errors if pointer capture was already lost.
    }
  };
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
        <SearchField
          label="Find an artist"
          value={journeySearch}
          onChange={setJourneySearch}
          placeholder="Search recorded artists"
        />
        {!!journeys.data?.choices.length && (
          <Field label="Artist">
            <Select
              value={journey?.key ?? ''}
              onChange={(event) => selectArtist(event.target.value)}
            >
              {journeys.data.choices.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.name} · {number(item.events)}
                </option>
              ))}
            </Select>
          </Field>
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
          <div className="explore-artist-picks">
            <span className="explore-artist-picks-label" id={picksLabelId}>
              {debouncedSearch ? 'Top matches' : 'Quick picks'}
            </span>
            <div
              className="explore-artist-strip"
              role="group"
              aria-labelledby={picksLabelId}
            >
              {journeys.data.choices.slice(0, 6).map((item) => (
                <button
                  type="button"
                  className={journey?.key === item.key ? 'selected' : ''}
                  key={item.key}
                  onClick={() => selectArtist(item.key)}
                  aria-pressed={journey?.key === item.key}
                  title={item.name}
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
          </div>
        )}
        {isEmpty &&
          (debouncedSearch ? (
            <EmptySearchState
              variant="inset"
              icon={<Search size={30} aria-hidden="true" />}
              headingLevel={3}
              title={`No artists match “${debouncedSearch}”`}
              filters={activeFilters}
              capabilities={journeysCapabilities}
              archive={archive}
              narrowedDescription="No recorded artists match your search for the active Content filter. Clear the search or broaden your content filter."
              defaultDescription="No recorded artists match your search. Try a different name or clear the search."
              onClearSearch={() => setJourneySearch('')}
              recovery={recovery}
            />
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
                    key={`artist:${journey.catalog?.id ?? journey.key}`}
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
              onPointerDown={handleChartPointerDown}
              onPointerMove={handleChartPointerMove}
              onPointerUp={handleChartPointerEnd}
              onPointerCancel={handleChartPointerEnd}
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
                aria-valuetext={
                  selected
                    ? `${selected.month}: ${number(selected.events)} recorded events`
                    : undefined
                }
                onChange={(event) => {
                  const month = months[Number(event.target.value)];
                  if (month && journey)
                    setSelectedMonth({ key: journey.key, month: month.month });
                }}
              />
              <span>{selected?.month}</span>
            </label>
            <p aria-live="polite" aria-atomic="true">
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
                {journey.returns.map((item) => {
                  const returnMonth = item.day.slice(0, 7);
                  return (
                    <button
                      type="button"
                      key={item.day}
                      aria-pressed={selected?.month === returnMonth}
                      onClick={() =>
                        setSelectedMonth({
                          key: journey.key,
                          month: returnMonth,
                        })
                      }
                    >
                      <strong>{number(item.days_away)} days</strong>
                      <span>away before {item.day}</span>
                    </button>
                  );
                })}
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
