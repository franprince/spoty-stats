import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  OriginComboboxListbox,
  useOriginCombobox,
  type OriginComboboxControls,
} from './OriginCombobox';
import { originsQuery } from './origins-query';
import { oneDecimal } from './story-values';
import { api } from '../../api';
import {
  ISO_COUNTRIES,
  countryLabel,
  searchCountries,
} from '../../shared/countries';
import type {
  ArtistOrigin,
  OriginArtistSearchItem,
  OriginArtistSearchResponse,
  StoryOriginsData,
  StoryValue,
} from '../../shared/listening-stories';
import { useMotionPreference } from '../motion/motion-preference';
import { EntityDetailsDialog } from '../EntityDetailsDialog';
import { QueryFeedback } from '../QueryFeedback';
import { Field, Input, SearchField, Select } from '../ui';
import { WORLD_LAND_PATH, COUNTRY_POINTS } from '../../shared/world-map';

interface Candidate {
  id: string;
  name: string;
  countries: string[];
  meaning: ArtistOrigin['meaning'];
  source_url: string;
  description: string;
}

interface SelectedOriginArtist {
  key: string;
  name: string;
  count?: number;
}

interface OriginCountryValue extends StoryValue {
  value: number;
}

const EMPTY_COUNTRIES: StoryValue[] = [];
const WORLD_LAND = <path d={WORLD_LAND_PATH} className="story-land" />;
const MAX_COUNTRIES = 10;

function formatEventCount(count: number): string {
  return `${count.toLocaleString()} ${count === 1 ? 'event' : 'events'}`;
}

export const Origins = memo(
  function Origins({
    month,
    query,
    open = true,
  }: {
    month: string | undefined;
    query: string;
    open?: boolean;
  }) {
    const { reducedMotion } = useMotionPreference();
    const [metric, setMetric] = useState<'share' | 'artists'>('share');
    const [country, setCountry] = useState('');
    const [artistDetail, setArtistDetail] = useState<
      StoryOriginsData['artists'][number] | null
    >(null);
    const [editorOpen, setEditorOpen] = useState(false);
    const [selectedArtist, setSelectedArtist] =
      useState<SelectedOriginArtist | null>(null);
    const [artistInput, setArtistInput] = useState('');
    const result = useQuery(originsQuery(query));
    const originsData = result.data;
    const monthByKey = useMemo(
      () =>
        new Map((originsData?.months ?? []).map((item) => [item.month, item])),
      [originsData?.months],
    );
    const monthOrigin = month ? monthByKey.get(month) : undefined;
    const selected =
      metric === 'share'
        ? monthOrigin?.countries || EMPTY_COUNTRIES
        : originsData?.origins.countries || EMPTY_COUNTRIES;
    const values = useMemo(
      () =>
        selected.map((item) => ({
          ...item,
          value:
            metric === 'share'
              ? item.share * 100
              : 'artist_count' in item
                ? (item.artist_count as number)
                : 0,
        })),
      [selected, metric],
    );
    const maximum = useMemo(
      () =>
        metric === 'share'
          ? 100
          : Math.max(1, ...values.map((item) => item.value)),
      [metric, values],
    );
    const mapValues = useMemo(
      () => values.filter((item) => COUNTRY_POINTS[item.key] && item.value > 0),
      [values],
    );
    const sortedValues = useMemo(
      () => values.toSorted((a, b) => b.value - a.value),
      [values],
    );
    const contributors = useMemo(
      () =>
        country && originsData
          ? originsData.origins.artists.filter((item) =>
              country === 'unknown'
                ? !item.countries.length
                : item.countries.includes(country),
            )
          : [],
      [originsData, country],
    );
    const toggleCountry = useCallback((key: string) => {
      setCountry((current) => (current === key ? '' : key));
    }, []);
    // Scrubbing to values without the selected country closes its callout; a
    // month that changed while the panel was collapsed keeps the selection.
    const [seen, setSeen] = useState({ selected, open });
    if (seen.selected !== selected || seen.open !== open) {
      setSeen({ selected, open });
      if (
        seen.open &&
        open &&
        originsData &&
        country &&
        !selected.some((item) => item.key === country)
      ) {
        setCountry('');
      }
    }
    const originByArtist = useMemo(
      () =>
        new Map(
          (originsData?.origins.entries ?? []).map((item) => [
            item.artist_key,
            item,
          ]),
        ),
      [originsData?.origins.entries],
    );
    // Stable, so playback ticks re-rendering Origins skip the memoized editor;
    // live saved origins are read from originByArtist rather than snapshotted.
    const handleSelectArtist = useCallback((artist: OriginArtistSearchItem) => {
      setSelectedArtist({
        key: artist.key,
        name: artist.name,
        count: artist.count,
      });
      setArtistInput(artist.name);
    }, []);
    // Editing the text keeps the chosen artist (and any unsaved draft in its
    // form) until another artist is picked or the field is emptied.
    const handleArtistInputChange = useCallback((value: string) => {
      setArtistInput(value);
      if (!value.trim()) setSelectedArtist(null);
    }, []);

    const failed = !!result.error && !result.isFetching;
    if (!originsData) {
      // Loading reads as the map's own chunk did; only a failure or a lost
      // connection gets a panel.
      if (!failed && !result.isPaused)
        return <p role="status">Loading world map…</p>;
      return (
        <section className="ui-panel story-panel">
          <QueryFeedback query={result} />
        </section>
      );
    }
    return (
      <section className="ui-panel story-panel">
        {failed && <QueryFeedback query={result} />}
        <h2>Where your soundtrack came from</h2>
        <p>
          Sourced artist geography, using each entry’s stated meaning. Multiple
          countries divide an artist’s listening contribution equally. Unknown
          artists stay visible; listener connection country is never used.
        </p>
        <Field label="Country measure">
          <Select
            value={metric}
            onChange={(event) => {
              setMetric(event.target.value as typeof metric);
              setCountry('');
            }}
          >
            <option value="share">Monthly recorded event share</option>
            <option value="artists">Distinct artists in selected period</option>
          </Select>
        </Field>
        <p>
          {metric === 'share'
            ? `${month || 'No selected month'} · ${((monthOrigin?.origin_coverage || 0) * 100).toFixed(1)}% of event contributions classified.`
            : 'Distinct artists cover the dashboard date range (not the month brush). Multiple origins overlap, so country counts are not additive.'}
        </p>
        <OriginsMap
          mapValues={mapValues}
          maximum={maximum}
          metric={metric}
          country={country}
          reducedMotion={reducedMotion}
          onSelectCountry={toggleCountry}
        />
        <OriginsCountryList
          sortedValues={sortedValues}
          metric={metric}
          country={country}
          onSelectCountry={toggleCountry}
        />
        {country && (
          <div className="story-callout">
            <div className="story-callout-header">
              <h3>{countryLabel(country)} · contributing artists</h3>
              <button
                type="button"
                aria-label={`Close ${countryLabel(country)} contributing artists`}
                onClick={() => setCountry('')}
              >
                Close
              </button>
            </div>
            <p>
              Event totals below cover the dashboard date range (not the month
              brush).
            </p>
            <ul>
              {contributors.slice(0, 40).map((artist) => {
                const origin = originByArtist.get(artist.key);
                return (
                  <li key={artist.key}>
                    <button onClick={() => setArtistDetail(artist)}>
                      {artist.name}
                    </button>{' '}
                    · {artist.events.toLocaleString()} events{' '}
                    {origin && (
                      <>
                        · {origin.meaning} ·{' '}
                        <a
                          href={origin.source_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Source
                        </a>
                        {origin.note && ` · ${origin.note}`}
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
            {contributors.length > 40 && (
              <p>Showing 40 of {contributors.length} artists.</p>
            )}
          </div>
        )}
        <OriginEditor
          origins={originsData.origins}
          query={query}
          open={editorOpen}
          onOpenChange={setEditorOpen}
          selectedArtist={selectedArtist}
          artistInput={artistInput}
          onArtistInputChange={handleArtistInputChange}
          onSelectArtist={handleSelectArtist}
          originByArtist={originByArtist}
        />
        <EntityDetailsDialog
          detail={
            artistDetail
              ? {
                  kind: 'artist',
                  item: {
                    key: artistDetail.key,
                    name: artistDetail.name,
                    artist: artistDetail.name,
                  },
                }
              : null
          }
          query={query}
          timezone={new URLSearchParams(query).get('timezone') || 'UTC'}
          onClose={() => setArtistDetail(null)}
        />
        <p className="story-footnote">
          Map geometry:{' '}
          <a
            href="https://www.naturalearthdata.com/about/terms-of-use/"
            target="_blank"
            rel="noreferrer"
          >
            Natural Earth, public domain
          </a>
          . Marks indicate countries, not exact artist locations.
        </p>
      </section>
    );
  },
  (prev, next) => {
    // Render once on collapse so reopening is told apart from scrubbing.
    if ((prev.open ?? true) !== (next.open ?? true)) return false;
    if (!(next.open ?? true)) return prev.query === next.query;
    return prev.month === next.month && prev.query === next.query;
  },
);

const OriginsMap = memo(function OriginsMap({
  mapValues,
  maximum,
  metric,
  country,
  reducedMotion,
  onSelectCountry,
}: {
  mapValues: OriginCountryValue[];
  maximum: number;
  metric: 'share' | 'artists';
  country: string;
  reducedMotion: boolean;
  onSelectCountry: (key: string) => void;
}) {
  return (
    <div className="story-world" role="group" aria-label="Artist country map">
      <svg
        viewBox="0 0 720 360"
        role="img"
        aria-label="World map with country marks proportional to selected values. Click a country mark or use the country buttons below for details."
      >
        {WORLD_LAND}
        {mapValues.map((item) => {
          const point = COUNTRY_POINTS[item.key];
          return (
            <circle
              key={item.key}
              cx={point.x}
              cy={point.y}
              r={Math.sqrt(item.value / maximum) * 35}
              style={reducedMotion ? { transition: 'none' } : undefined}
              className={
                country === item.key
                  ? 'story-country selected'
                  : 'story-country'
              }
              onClick={() => onSelectCountry(item.key)}
            >
              <title>
                {point.name}: {item.value.toFixed(1)}
                {metric === 'share' ? '%' : ' artists'}
              </title>
            </circle>
          );
        })}
      </svg>
    </div>
  );
});

const OriginsCountryList = memo(function OriginsCountryList({
  sortedValues,
  metric,
  country,
  onSelectCountry,
}: {
  sortedValues: OriginCountryValue[];
  metric: 'share' | 'artists';
  country: string;
  onSelectCountry: (key: string) => void;
}) {
  return (
    <div className="story-country-list">
      {sortedValues.map((item) => (
        <button
          key={item.key}
          aria-pressed={country === item.key}
          onClick={() => onSelectCountry(item.key)}
        >
          <span>{countryLabel(item.key)}</span>
          <strong>
            {oneDecimal.format(item.value)}
            {metric === 'share' ? '%' : ' artists'}
          </strong>
        </button>
      ))}
    </div>
  );
});

const OriginEditor = memo(function OriginEditor({
  origins,
  query,
  open,
  onOpenChange,
  selectedArtist,
  artistInput,
  onArtistInputChange,
  onSelectArtist,
  originByArtist,
}: {
  origins: StoryOriginsData;
  query: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedArtist: SelectedOriginArtist | null;
  artistInput: string;
  onArtistInputChange: (value: string) => void;
  onSelectArtist: (artist: OriginArtistSearchItem) => void;
  originByArtist: Map<string, ArtistOrigin>;
}) {
  const [debouncedQuery, setDebouncedQuery] = useState(artistInput.trim());

  useEffect(() => {
    const trimmed = artistInput.trim();
    const timer = setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, 150);
    return () => clearTimeout(timer);
  }, [artistInput]);

  // Shares the stories' key family, so archive revisions and saved origins
  // refresh it like the other analytics reads.
  const artistSearch = useQuery({
    queryKey: ['listening-stories', query, 'origin-artists', debouncedQuery],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams(query);
      if (debouncedQuery) params.set('q', debouncedQuery);
      params.set('limit', '50');
      return api<OriginArtistSearchResponse>(
        `/api/artist-origins/artists?${params.toString()}`,
        { signal },
      );
    },
    enabled: open,
    placeholderData: (previous) => previous,
  });

  const fallbackOptions = useMemo<OriginArtistSearchItem[]>(() => {
    const term = artistInput.trim().toLowerCase();
    return origins.artists
      .map((item, index) => {
        const origin = originByArtist.get(item.key);
        return {
          key: item.key,
          name: item.name,
          count: item.events,
          ms: 0,
          rank: index + 1,
          ...(origin ? { origin } : {}),
        };
      })
      .filter((item) => !term || item.name.toLowerCase().includes(term))
      .slice(0, 50);
  }, [origins.artists, originByArtist, artistInput]);

  const searchFailed = artistSearch.isError && !artistSearch.isFetching;
  const hasSearchPayload =
    !searchFailed && Array.isArray(artistSearch.data?.artists);
  // Until the archive answers for the text as typed, narrow the previous
  // answer locally, so Enter never picks an artist that no longer matches.
  const typedTerm = artistInput.trim().toLowerCase();
  const searchStale =
    artistSearch.isPlaceholderData || debouncedQuery !== artistInput.trim();
  const options = useMemo(
    () =>
      !hasSearchPayload
        ? fallbackOptions
        : searchStale && typedTerm
          ? artistSearch.data!.artists.filter((item) =>
              item.name.toLowerCase().includes(typedTerm),
            )
          : artistSearch.data!.artists,
    [
      hasSearchPayload,
      fallbackOptions,
      searchStale,
      typedTerm,
      artistSearch.data,
    ],
  );
  const totalMatches = hasSearchPayload
    ? artistSearch.data!.total
    : fallbackOptions.length;
  const archiveTotal = hasSearchPayload
    ? (artistSearch.data!.archive_total ?? artistSearch.data!.total)
    : origins.artists.length;

  function chooseArtist(
    item: OriginArtistSearchItem,
    controls: OriginComboboxControls,
  ) {
    onSelectArtist(item);
    controls.setOpen(false);
    controls.setActiveIndex(0);
  }

  const combobox = useOriginCombobox({
    optionCount: options.length,
    onSelectIndex: (index, controls) => {
      chooseArtist(options[index], controls);
    },
  });

  const currentOrigin = selectedArtist
    ? originByArtist.get(selectedArtist.key)
    : undefined;

  return (
    <details
      open={open}
      onToggle={(event) => onOpenChange(event.currentTarget.open)}
      className="story-origin-editor"
    >
      <summary>Add or correct sourced artist geography</summary>
      <p>
        Search any artist in your music archive, look up public metadata on
        demand or pick countries yourself, then save the verified assignment.
        Searches send only the entered artist name to MusicBrainz. Corrections
        travel with archive backups.
      </p>
      <p>
        Assignments stay attached to the exact recorded artist or artist group.
        Regrouping can require a new sourced assignment; old assignments are
        retained in full backups.
      </p>
      <div className="story-combobox" {...combobox.wrapperProps}>
        <label htmlFor={combobox.inputId} className="story-combobox-label">
          Archive artist
        </label>
        <input
          {...combobox.inputProps}
          className="story-combobox-input"
          placeholder="Search any artist in your music archive…"
          value={artistInput}
          onChange={(event) => {
            onArtistInputChange(event.target.value);
            combobox.setOpen(true);
            combobox.setActiveIndex(0);
          }}
        />
        <OriginComboboxListbox
          open={combobox.open}
          listboxId={combobox.listboxId}
          label="Archive artists"
          options={options}
          activeIndex={combobox.clampedIndex}
          getOptionKey={(item) => item.key}
          onActiveIndexChange={combobox.setActiveIndex}
          onSelectOption={(item) => chooseArtist(item, combobox)}
          renderOption={(item) => {
            const origin = originByArtist.get(item.key);
            return (
              <>
                <span className="story-combobox-option-main">
                  <strong>{item.name}</strong> · {formatEventCount(item.count)}
                  {item.rank > 500 && ` · Rank #${item.rank.toLocaleString()}`}
                </span>
                <span
                  className={
                    origin
                      ? 'story-combobox-badge is-sourced'
                      : 'story-combobox-badge'
                  }
                >
                  {origin
                    ? `Sourced: ${origin.countries.join(', ')}`
                    : 'Not sourced'}
                </span>
              </>
            );
          }}
          footer={
            searchFailed
              ? `Couldn’t search the whole archive: ${artistSearch.error.message.replace(/\.$/, '')}. Showing the most played artists in this view.`
              : (artistSearch.isFetching && !hasSearchPayload) ||
                  (hasSearchPayload && searchStale)
                ? 'Searching music archive…'
                : totalMatches === 0
                  ? 'No matching artists in your music archive.'
                  : `Searching entire music archive · ${totalMatches.toLocaleString()} ${totalMatches === 1 ? 'match' : 'matches'}${archiveTotal > 0 ? ` of ${archiveTotal.toLocaleString()} artists` : ''}`
          }
        />
      </div>
      {selectedArtist && (
        <OriginEditorForm
          key={selectedArtist.key}
          artist={selectedArtist}
          currentOrigin={currentOrigin}
        />
      )}
    </details>
  );
});

function originSignature(origin: ArtistOrigin | undefined): string {
  return origin
    ? JSON.stringify([
        origin.updated_at,
        origin.countries,
        origin.meaning,
        origin.source_url,
        origin.note,
      ])
    : '';
}

function OriginEditorForm({
  artist,
  currentOrigin,
}: {
  artist: SelectedOriginArtist;
  currentOrigin: ArtistOrigin | undefined;
}) {
  const client = useQueryClient();
  const hasSavedOrigin = Boolean(currentOrigin);
  const [countries, setCountries] = useState<string[]>(
    () => currentOrigin?.countries ?? [],
  );
  const [meaning, setMeaning] = useState<ArtistOrigin['meaning']>(
    () => currentOrigin?.meaning ?? 'origin',
  );
  const [source, setSource] = useState(() => currentOrigin?.source_url ?? '');
  const [note, setNote] = useState(() => currentOrigin?.note ?? '');
  // The saved origin the fields were last seeded from. When the live origin
  // changes (a save elsewhere, a refetch), a clean form follows it; a form
  // with unsaved edits keeps them.
  const [seededFrom, setSeededFrom] = useState(currentOrigin);
  if (originSignature(currentOrigin) !== originSignature(seededFrom)) {
    const clean =
      countries.join() === (seededFrom?.countries ?? []).join() &&
      meaning === (seededFrom?.meaning ?? 'origin') &&
      source === (seededFrom?.source_url ?? '') &&
      note === (seededFrom?.note ?? '');
    setSeededFrom(currentOrigin);
    if (clean) {
      setCountries(currentOrigin?.countries ?? []);
      setMeaning(currentOrigin?.meaning ?? 'origin');
      setSource(currentOrigin?.source_url ?? '');
      setNote(currentOrigin?.note ?? '');
    }
  }
  const countryInputRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState(() => artist.name);
  const [countryError, setCountryError] = useState('');
  const [found, setFound] = useState<{
    artistKey: string;
    candidates: Candidate[];
  } | null>(null);

  const results = found?.artistKey === artist.key ? found.candidates : [];

  const lookup = useMutation({
    mutationFn: ({ search }: { artistKey: string; search: string }) =>
      api<{ candidates: Candidate[] }>(
        `/api/artist-origins/search?q=${encodeURIComponent(search)}`,
      ),
    onSuccess: (result, request) =>
      setFound({ artistKey: request.artistKey, candidates: result.candidates }),
  });

  const save = useMutation({
    mutationFn: (remove: boolean) =>
      api('/api/artist-origins', {
        method: remove ? 'DELETE' : 'POST',
        body: JSON.stringify(
          remove
            ? { artist_key: artist.key }
            : {
                artist_key: artist.key,
                countries,
                meaning,
                source_url: source,
                note,
              },
        ),
      }),
    onSuccess: (_, remove) => {
      if (remove) {
        setCountries([]);
        setMeaning('origin');
        setSource('');
        setNote('');
        // Reset disables itself; keep keyboard focus in the form.
        countryInputRef.current?.focus();
      }
      return client.invalidateQueries({ queryKey: ['listening-stories'] });
    },
  });

  function clearSaveStatus() {
    if (save.isSuccess || save.isError) save.reset();
  }

  function updateCountries(next: string[]) {
    clearSaveStatus();
    setCountries(next);
    if (next.length > 0 && countryError) setCountryError('');
  }

  return (
    <>
      <div className="story-fields">
        <SearchField
          label="Public artist search"
          value={search}
          onChange={setSearch}
        />
        <button
          type="button"
          disabled={lookup.isPending || search.trim().length < 2}
          onClick={() => lookup.mutate({ artistKey: artist.key, search })}
        >
          {lookup.isPending ? 'Searching…' : 'Search MusicBrainz'}
        </button>
      </div>
      {lookup.error && <p role="alert">{lookup.error.message}</p>}
      {lookup.isSuccess && !results.length && (
        <p>
          No candidates with sourced country metadata. You can enter another
          public source below.
        </p>
      )}
      {!!results.length && (
        <ul className="story-candidates">
          {results.map((candidate) => (
            <li key={candidate.id}>
              <strong>{candidate.name}</strong> ·{' '}
              {candidate.countries.map(countryLabel).join(', ')}
              <p>{candidate.description}</p>
              <a href={candidate.source_url} target="_blank" rel="noreferrer">
                Inspect source
              </a>{' '}
              <button
                type="button"
                onClick={() => {
                  const validCodes = [
                    ...new Set(
                      candidate.countries
                        .map((code) => code.trim().toUpperCase())
                        .filter((code) => ISO_COUNTRIES.has(code)),
                    ),
                  ].slice(0, MAX_COUNTRIES);
                  updateCountries(validCodes);
                  setMeaning(candidate.meaning);
                  setSource(candidate.source_url);
                  setNote(candidate.description);
                }}
              >
                Use this candidate
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (countries.length === 0) {
            clearSaveStatus();
            setCountryError('Choose at least one country.');
            return;
          }
          setCountryError('');
          save.mutate(false);
        }}
      >
        <CountryChipPicker
          selected={countries}
          onChange={updateCountries}
          max={MAX_COUNTRIES}
          inputRef={countryInputRef}
        />
        {countryError && <p role="alert">{countryError}</p>}
        <div className="story-fields">
          <Field label="Country meaning">
            <Select
              value={meaning}
              onChange={(event) => {
                clearSaveStatus();
                setMeaning(event.target.value as ArtistOrigin['meaning']);
              }}
            >
              <option value="origin">Sourced origin</option>
              <option value="birthplace">Birthplace</option>
              <option value="formation">Group formation</option>
              <option value="associated country">Associated country</option>
            </Select>
          </Field>
          <Field label="Public source URL">
            <Input
              required
              type="url"
              value={source}
              onChange={(event) => {
                clearSaveStatus();
                setSource(event.target.value);
              }}
            />
          </Field>
          <Field label="Source note">
            <Input
              maxLength={1000}
              value={note}
              onChange={(event) => {
                clearSaveStatus();
                setNote(event.target.value);
              }}
            />
          </Field>
        </div>
        <div className="story-fields">
          <button disabled={save.isPending} type="submit">
            {save.isPending && !save.variables
              ? 'Saving…'
              : 'Save sourced geography'}
          </button>
          <button
            disabled={save.isPending || !hasSavedOrigin}
            type="button"
            onClick={() => save.mutate(true)}
          >
            {save.isPending && save.variables
              ? 'Resetting…'
              : 'Reset to Unknown'}
          </button>
        </div>
      </form>
      {save.error && <p role="alert">{save.error.message}</p>}
      {save.isSuccess && (
        <p role="status">
          {save.variables
            ? 'Artist geography reset to Unknown.'
            : 'Artist geography updated.'}
        </p>
      )}
    </>
  );
}

function CountryChipPicker({
  selected,
  onChange,
  max = MAX_COUNTRIES,
  inputRef,
}: {
  selected: string[];
  onChange: (next: string[]) => void;
  max?: number;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const [input, setInput] = useState('');

  const matches = useMemo(
    () => searchCountries(input, selected).slice(0, 12),
    [input, selected],
  );
  const atLimit = selected.length >= max;

  function addCountry(code: string, controls: OriginComboboxControls) {
    if (selected.length >= max || selected.includes(code)) return;
    onChange([...selected, code]);
    setInput('');
    controls.setActiveIndex(0);
    if (selected.length + 1 >= max) controls.setOpen(false);
  }

  function removeCountry(code: string) {
    onChange(selected.filter((item) => item !== code));
  }

  const combobox = useOriginCombobox({
    optionCount: matches.length,
    disabled: atLimit,
    openOnFocus: !atLimit,
    preventEnterSubmit: true,
    onSelectIndex: (index, controls) => {
      addCountry(matches[index].code, controls);
    },
    onKeyDown: (event) => {
      if (event.key === 'Backspace' && !input && selected.length > 0) {
        removeCountry(selected[selected.length - 1]);
      }
    },
  });

  return (
    <div className="story-country-picker" {...combobox.wrapperProps}>
      <label htmlFor={combobox.inputId} className="story-combobox-label">
        Countries (1 to {max})
      </label>
      <div className="story-country-chips">
        {selected.map((code) => {
          const name = countryLabel(code);
          return (
            <span key={code} className="story-country-chip">
              <span>
                {name} ({code})
              </span>
              <button
                type="button"
                className="story-country-chip-remove"
                aria-label={`Remove ${name}`}
                onClick={() => removeCountry(code)}
              >
                ×
              </button>
            </span>
          );
        })}
        {/* At the limit the input stays focusable (a disabled field would drop
            keyboard focus to the page); it refuses text and explains why. */}
        <Input
          {...combobox.inputProps}
          ref={inputRef}
          className="story-country-input"
          placeholder={
            atLimit
              ? `Maximum of ${max} countries selected`
              : 'Add country by name or code…'
          }
          value={atLimit ? '' : input}
          onChange={(event) => {
            combobox.setOpen(true);
            if (atLimit) return;
            setInput(event.target.value);
            combobox.setActiveIndex(0);
          }}
        />
      </div>
      <OriginComboboxListbox
        open={combobox.open}
        listboxId={combobox.listboxId}
        label="Countries"
        className="story-combobox-list story-country-options"
        options={atLimit ? [] : matches}
        activeIndex={combobox.clampedIndex}
        getOptionKey={(option) => option.code}
        onActiveIndexChange={combobox.setActiveIndex}
        onSelectOption={(option) => addCountry(option.code, combobox)}
        renderOption={(option) => (
          <span>
            {option.name} ({option.code})
          </span>
        )}
        footer={
          atLimit
            ? `Maximum of ${max} countries selected. Remove one to add another.`
            : matches.length === 0
              ? 'No matching countries.'
              : null
        }
      />
    </div>
  );
}
