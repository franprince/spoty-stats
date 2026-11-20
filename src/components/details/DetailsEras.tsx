import { useId, useMemo, useState, type CSSProperties } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, number } from '../../api';
import type { LifeChapter } from '../../shared/explore';
import { FORMAT_NAME, plural, span } from '../explore/discography/copy';
import {
  pressRecords,
  readChapters,
  readStories,
} from '../explore/discography/eras';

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
}: {
  artistKey: string;
  name: string;
  query: string;
  color: string;
}) {
  const headingId = useId();
  const client = useQueryClient();
  const key = ['listening-stories', query];
  const [asked, setAsked] = useState(
    () => client.getQueryData(key) !== undefined,
  );
  const stories = useQuery({
    queryKey: key,
    queryFn: () => api<unknown>('/api/listening-stories?' + query),
    enabled: asked,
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
  // Only with nothing to show: a failed refresh keeps the eras it has.
  const failed = read === null && (stories.isError || stories.isSuccess);
  return (
    <section className="details-eras" aria-labelledby={headingId}>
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
            {led.map((record) => (
              <li key={record.id}>
                <span
                  className="details-era-spine"
                  aria-hidden="true"
                  style={{ '--spine-color': color } as CSSProperties}
                >
                  {record.cat}
                </span>
                <span className="details-era-words">
                  <strong>{record.title}</strong>
                  <span>
                    {FORMAT_NAME[record.format]} ·{' '}
                    {span(record.first, record.last)} · led {record.led} of{' '}
                    {plural(record.months.length, 'month')}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
