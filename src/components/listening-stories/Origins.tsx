import { memo, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { originsQuery } from './origins-query';
import { api } from '../../api';
import type {
  ArtistOrigin,
  StoryOriginsData,
  StoryValue,
} from '../../shared/listening-stories';
import { useMotionPreference } from '../motion/motion-preference';
import { EntityDetailsDialog } from '../EntityDetailsDialog';
import { QueryFeedback } from '../QueryFeedback';
import { WORLD_LAND_PATH, COUNTRY_POINTS } from '../../shared/world-map';

interface Candidate {
  id: string;
  name: string;
  countries: string[];
  meaning: ArtistOrigin['meaning'];
  source_url: string;
  description: string;
}
const EMPTY_COUNTRIES: StoryValue[] = [];
const countryName = (code: string) =>
  code === 'unknown' ? 'Unknown' : COUNTRY_POINTS[code]?.name || code;

export function Origins({
  month,
  query,
}: {
  month: string | undefined;
  query: string;
}) {
  const { reducedMotion } = useMotionPreference();
  const [metric, setMetric] = useState<'share' | 'artists'>('share');
  const [country, setCountry] = useState('');
  const [artistDetail, setArtistDetail] = useState<
    StoryOriginsData['artists'][number] | null
  >(null);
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
    () => [...values].sort((a, b) => b.value - a.value),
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
  const failed = !!result.error && !result.isFetching;
  if (!originsData) {
    // Loading reads as the map's own chunk did; only a failure or a lost
    // connection gets a panel.
    if (!failed && !result.isPaused)
      return <p role="status">Loading world map…</p>;
    return (
      <section className="panel story-panel">
        <QueryFeedback query={result} />
      </section>
    );
  }
  return (
    <section className="panel story-panel">
      {failed && <QueryFeedback query={result} />}
      <h2>Where your soundtrack came from</h2>
      <p>
        Sourced artist geography, using each entry’s stated meaning. Multiple
        countries divide an artist’s listening contribution equally. Unknown
        artists stay visible; listener connection country is never used.
      </p>
      <label>
        Country measure{' '}
        <select
          value={metric}
          onChange={(event) => setMetric(event.target.value as typeof metric)}
        >
          <option value="share">Monthly recorded event share</option>
          <option value="artists">Distinct artists in selected period</option>
        </select>
      </label>
      <p>
        {metric === 'share'
          ? `${month || 'No selected month'} · ${((monthOrigin?.origin_coverage || 0) * 100).toFixed(1)}% of event contributions classified.`
          : 'Distinct artists cover the dashboard date range (not the month brush). Multiple origins overlap, so country counts are not additive.'}
      </p>
      <div className="story-world" role="group" aria-label="Artist country map">
        <svg
          viewBox="0 0 720 360"
          role="img"
          aria-label="World map with country marks proportional to selected values. Click a country mark or use the country buttons below for details."
        >
          <path d={WORLD_LAND_PATH} className="story-land" />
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
                onClick={() => setCountry(item.key)}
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
      <div className="story-country-list">
        {sortedValues.map((item) => (
          <button
            key={item.key}
            aria-pressed={country === item.key}
            onClick={() => setCountry(item.key)}
          >
            <span>{countryName(item.key)}</span>
            <strong>
              {item.value.toLocaleString(undefined, {
                maximumFractionDigits: 1,
              })}
              {metric === 'share' ? '%' : ' artists'}
            </strong>
          </button>
        ))}
      </div>
      {country && (
        <div className="story-callout">
          <h3>{countryName(country)} · contributing artists</h3>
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
      <OriginEditor origins={originsData.origins} />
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
}

const OriginEditor = memo(function OriginEditor({
  origins,
}: {
  origins: StoryOriginsData;
}) {
  const client = useQueryClient();
  const [artistKey, setArtistKey] = useState('');
  const [countries, setCountries] = useState('');
  const [meaning, setMeaning] = useState<ArtistOrigin['meaning']>('origin');
  const [source, setSource] = useState('');
  const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const [found, setFound] = useState<{
    artistKey: string;
    candidates: Candidate[];
  } | null>(null);
  const results = found?.artistKey === artistKey ? found.candidates : [];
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
            ? { artist_key: artistKey }
            : {
                artist_key: artistKey,
                countries: countries
                  .split(',')
                  .map((item) => item.trim().toUpperCase())
                  .filter(Boolean),
                meaning,
                source_url: source,
                note,
              },
        ),
      }),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: ['listening-stories'] }),
  });
  function selectArtist(key: string) {
    setArtistKey(key);
    const entry = origins.entries.find((item) => item.artist_key === key);
    setCountries(entry?.countries.join(', ') || '');
    setMeaning(entry?.meaning || 'origin');
    setSource(entry?.source_url || '');
    setNote(entry?.note || '');
    setFound(null);
    lookup.reset();
    setSearch(origins.artists.find((item) => item.key === key)?.name || '');
    save.reset();
  }
  return (
    <details className="story-origin-editor">
      <summary>Add or correct sourced artist geography</summary>
      <p>
        Choose the artist, look up public metadata on demand or enter a source
        yourself, then save the verified assignment. Searches send only the
        entered artist name to MusicBrainz. Corrections travel with archive
        backups.
      </p>
      <p>
        Assignments stay attached to the exact recorded artist or artist group.
        Regrouping can require a new sourced assignment; old assignments are
        retained in full backups.
      </p>
      {origins.artists.length >= 500 && (
        <p>
          The selector shows the 500 most recorded artists in the dashboard date
          range. Narrow the dashboard date filters to find other artists.
        </p>
      )}
      <label>
        Recorded artist{' '}
        <select
          value={artistKey}
          onChange={(event) => selectArtist(event.target.value)}
        >
          <option value="">Choose an artist</option>
          {origins.artists.map((item) => (
            <option key={item.key} value={item.key}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      {artistKey && (
        <>
          <div className="story-fields">
            <label>
              Public artist search{' '}
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <button
              disabled={lookup.isPending || search.trim().length < 2}
              onClick={() => lookup.mutate({ artistKey, search })}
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
                  {candidate.countries.map(countryName).join(', ')}
                  <p>{candidate.description}</p>
                  <a
                    href={candidate.source_url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Inspect source
                  </a>{' '}
                  <button
                    onClick={() => {
                      setCountries(candidate.countries.join(', '));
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
              save.mutate(false);
            }}
          >
            <div className="story-fields">
              <label>
                Country codes (ISO 2, comma separated)
                <input
                  required
                  value={countries}
                  placeholder="AR, UY"
                  onChange={(event) => setCountries(event.target.value)}
                />
              </label>
              <label>
                Country meaning
                <select
                  value={meaning}
                  onChange={(event) =>
                    setMeaning(event.target.value as ArtistOrigin['meaning'])
                  }
                >
                  <option value="origin">Sourced origin</option>
                  <option value="birthplace">Birthplace</option>
                  <option value="formation">Group formation</option>
                  <option value="associated country">Associated country</option>
                </select>
              </label>
              <label>
                Public source URL
                <input
                  required
                  type="url"
                  value={source}
                  onChange={(event) => setSource(event.target.value)}
                />
              </label>
              <label>
                Source note
                <input
                  maxLength={1000}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
              </label>
            </div>
            <div className="story-fields">
              <button disabled={save.isPending} type="submit">
                Save sourced geography
              </button>
              <button
                disabled={
                  save.isPending ||
                  !origins.entries.some(
                    (entry) => entry.artist_key === artistKey,
                  )
                }
                type="button"
                onClick={() => save.mutate(true)}
              >
                Reset to Unknown
              </button>
            </div>
          </form>
          {save.error && <p role="alert">{save.error.message}</p>}
          {save.isSuccess && <p role="status">Artist geography updated.</p>}
        </>
      )}
    </details>
  );
});
