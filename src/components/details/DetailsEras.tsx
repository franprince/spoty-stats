import { useId, useMemo, useState, type CSSProperties } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { api, number } from '../../api';
import {
  isPlainLeftClick,
  isValidChapterRecordId,
  locationSearch,
} from '../../navigation';
import type { LifeChapter } from '../../shared/explore';
import { FORMAT_NAME, plural, span } from '../explore/discography/copy';
import {
  pressRecords,
  readChapters,
  readStories,
} from '../explore/discography/eras';
import { ButtonLink, filtersFromQuery } from '../ui';

/** How many eras show before "Show all". */
const FIRST = 6;

/**
 * The eras an artist led on Life chapters' Discography shelf, pressed from
 * the same request and the same rules (P4-R1), so the two always agree.
 * That request is large, so it is read from the cache when Stories or Life
 * chapters already made it, and otherwise only when asked (P5a-R4).
 */
export function DetailsEras({
  artistKey,
  name,
  query,
  color,
  onOpenLifeChapter,
}: {
  artistKey: string;
  name: string;
  query: string;
  color: string;
  onOpenLifeChapter?: (chapterId: string) => void;
}) {
  const headingId = useId();
  const client = useQueryClient();
  const [all, setAll] = useState(false);
  const erasKey = ['listening-stories', query, 'eras'];
  const storiesKey = ['listening-stories', query];
  const [asked, setAsked] = useState(() => {
    if (client.getQueryData(erasKey) !== undefined) return true;
    const state = client.getQueryState(storiesKey);
    return (
      state !== undefined && !state.isInvalidated && state.data !== undefined
    );
  });
  const stories = useQuery({
    queryKey: erasKey,
    queryFn: ({ signal }) =>
      api<unknown>('/api/listening-stories/eras?' + query, { signal }),
    enabled: asked,
    initialData: () => {
      const state = client.getQueryState<unknown>(storiesKey);
      return state && !state.isInvalidated ? state.data : undefined;
    },
    initialDataUpdatedAt: () => {
      const state = client.getQueryState(storiesKey);
      return state && !state.isInvalidated && state.data !== undefined
        ? state.dataUpdatedAt
        : undefined;
    },
    // Cached eras are reused, not downloaded again on every open; a data
    // change invalidates them, which still refetches.
    staleTime: Infinity,
  });
  const chapters = useQuery({
    queryKey: ['chapters'],
    queryFn: () => api<{ chapters: LifeChapter[] }>('/api/chapters'),
    enabled: asked,
  });
  const read = useMemo(() => readStories(stories.data), [stories.data]);
  // A shelf of eras alone would be rearranged once chapters arrive, so it
  // waits for them (P4-R8); a failed chapters request presses eras alone.
  const settled = read !== null && (chapters.isSuccess || chapters.isError);
  const chapterList = useMemo(
    () => readChapters(chapters.data),
    [chapters.data],
  );
  const shelf = useMemo(
    () =>
      settled && read
        ? pressRecords({
            months: read.months,
            turns: read.turns,
            names: read.names,
            chapters: chapterList,
          }).records
        : [],
    [settled, read, chapterList],
  );
  const led = shelf.filter((record) => record.leader?.key === artistKey);
  const filters = useMemo(() => filtersFromQuery(query), [query]);
  // Only with nothing to show: a failed refresh keeps the eras it has.
  const failed = read === null && (stories.isError || stories.isSuccess);
  return (
    <section aria-labelledby={headingId}>
      <h3 id={headingId}>Eras it led on the shelf</h3>
      {!asked ? (
        <>
          <p>Life chapters presses your listening into records, one per era.</p>
          <button
            type="button"
            className="details-more"
            onClick={() => setAsked(true)}
          >
            Find its eras on the shelf
          </button>
        </>
      ) : failed ? (
        <p role="alert">
          Couldn’t load the eras.{' '}
          <button
            type="button"
            className="text-button"
            onClick={() => {
              void stories.refetch();
              if (chapters.isError) void chapters.refetch();
            }}
          >
            Try again
          </button>
        </p>
      ) : !settled ? (
        <p role="status">Pressing the shelf…</p>
      ) : led.length === 0 ? (
        <p role="status">
          {name} led none of the shelf’s {plural(shelf.length, 'record')}.
        </p>
      ) : (
        <>
          <p role="status">
            {name} led {plural(led.length, 'record')} of the shelf’s{' '}
            {number(shelf.length)}.
          </p>
          <ol className="details-era-list">
            {(all ? led : led.slice(0, FIRST)).map((record) => {
              const eraLabel = record.named
                ? record.title
                : span(record.first, record.last);
              const href = isValidChapterRecordId(record.id)
                ? locationSearch({
                    tab: 'explore',
                    section: 'chapters',
                    chapter: record.id,
                    filters,
                  })
                : null;
              return (
                <li key={record.id}>
                  <div className="details-era-main">
                    <span
                      className="details-era-spine"
                      aria-hidden="true"
                      style={{ '--spine-color': color } as CSSProperties}
                    >
                      {record.cat}
                    </span>
                    {/* An era the owner named leads with its name; the others,
                        titled by this very artist, lead with their months. */}
                    <span className="details-era-words">
                      <strong>{eraLabel}</strong>
                      <span>
                        {FORMAT_NAME[record.format]} ·{' '}
                        {record.named &&
                          `${span(record.first, record.last)} · `}
                        led {record.led} of{' '}
                        {plural(record.months.length, 'month')}
                      </span>
                    </span>
                  </div>
                  {href && (
                    <ButtonLink
                      variant="link"
                      size="compact"
                      className="details-row-link"
                      href={href}
                      aria-label={`Open in Life chapters for ${eraLabel}`}
                      onClick={(event) => {
                        if (
                          !onOpenLifeChapter ||
                          !isPlainLeftClick(event.nativeEvent)
                        ) {
                          return;
                        }
                        event.preventDefault();
                        onOpenLifeChapter(record.id);
                      }}
                    >
                      Open in Life chapters
                      <ArrowRight size={14} aria-hidden="true" />
                    </ButtonLink>
                  )}
                </li>
              );
            })}
          </ol>
          {led.length > FIRST && (
            <button
              type="button"
              className="details-more"
              aria-expanded={all}
              onClick={() => setAll(!all)}
            >
              {all
                ? `Show the first ${FIRST}`
                : `Show all ${led.length} records`}
            </button>
          )}
        </>
      )}
    </section>
  );
}
