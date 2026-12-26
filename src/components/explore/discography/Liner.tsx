import { memo, useId, useMemo, useState, type CSSProperties } from 'react';
import { number } from '../../../api';
import type { ChapterSummary } from '../../../shared/types';
import { Artwork } from '../../Artwork';
import { useEntityDetails } from '../../entity-details-context';
import { QueryFeedback } from '../../QueryFeedback';
import { Equalizer } from '../../motion/Equalizer';
import { InlineConfirm } from '../../ui';
import { measured, sentence } from '../format';
import { ChapterForm } from './ChapterForm';
import type { ChapterDraft } from './draft';
import {
  clock,
  dayText,
  formatSentence,
  leadShare,
  monthColor,
  monthLong,
  monthName,
  percent,
  sidesOf,
  span,
  wholeHours,
} from './copy';
import { recordDays, type PressedRecord } from './eras';

/** The page's report query, as far as the liner reads it. */
export type ChapterReport = {
  data: ChapterSummary | undefined;
  error: Error | null;
  isFetching: boolean;
  isPaused: boolean;
  refetch: () => unknown;
};

import type { ComparePeriods } from '../../../shared/explore';
export type { ComparePeriods };

const joinNames = (names: string[]) =>
  names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
/** 'Jan, Mar and Apr 2024', or with years when they differ. */
function listMonths(months: string[]) {
  const years = new Set(months.map((m) => m.slice(0, 4)));
  return years.size === 1
    ? `${joinNames(months.map((m) => monthName(m).slice(0, 3)))} ${months[0].slice(0, 4)}`
    : joinNames(
        months.map((m) => `${monthName(m).slice(0, 3)} ${m.slice(0, 4)}`),
      );
}

/**
 * The record's liner notes, printed matter with square edges: the title,
 * what kind of record it is and when, the facts, its features, a tracklist
 * by side (one track a month, the one under the needle marked), the chapter
 * actions and, after the first record, a comparison with the one before.
 * A life chapter keeps its exact figures and leading artists from its own
 * report. Keyed on the record by the page.
 */
export function Liner({
  record,
  color,
  pressing,
  archiveEnd,
  index,
  running,
  previous,
  report,
  saving,
  error,
  draft,
  onEdit,
  onDraft,
  onCancel,
  onSave,
  onDelete,
  onCompare,
  onFilterChapter,
}: {
  record: PressedRecord;
  color: string;
  pressing: boolean;
  /** The selection's last counted day, for the open record's note. */
  archiveEnd: string | null;
  index: number;
  running: boolean;
  previous: PressedRecord | null;
  /**
   * A chapter's own report query; null when the chapter's days fall outside
   * the selection's counted days, so there is nothing to ask for.
   */
  report: ChapterReport | null;
  saving: boolean;
  error: string;
  /** The open form's draft, held by the page; null while closed. */
  draft: ChapterDraft | null;
  /** Opens the form on this record: its chapter, or a new one on its days. */
  onEdit: (draft: ChapterDraft) => void;
  onDraft: (draft: ChapterDraft) => void;
  onCancel: () => void;
  onSave: (draft: ChapterDraft) => void;
  onDelete: (id: string) => void | Promise<void>;
  onCompare: (periods: ComparePeriods) => void;
  onFilterChapter?: (from: string, to: string) => void;
}) {
  const details = useEntityDetails();
  const openEntity = details?.openEntityDetails;
  const titleId = useId();
  const [chosen, setChosen] = useState(0);
  // A side picked by hand stays, even while the needle plays another.
  const [picked, setPicked] = useState(false);
  const sides = useMemo(() => sidesOf(record), [record]);
  const playingSide =
    running && !picked
      ? sides.findIndex((s) => s.tracks.some((t) => t.index === index))
      : -1;
  const shown = sides[playingSide >= 0 ? playingSide : chosen] ?? sides[0];
  const count = record.months.length;
  const share = useMemo(() => leadShare(record), [record]);
  const chapter = record.chapter;
  const days = recordDays(record);
  const what = chapter ? 'chapter' : 'era';
  // A chapter's own days give its exact figures; its months, the rest.
  const exact = chapter ? report?.data?.summary : undefined;
  const initial: ChapterDraft = chapter
    ? { ...chapter }
    : { id: '', title: '', note: '', from_day: days.from, to_day: days.to };
  return (
    <article
      className="disco-liner"
      aria-labelledby={titleId}
      style={{ '--c': color } as CSSProperties}
    >
      <header>
        <h3 id={titleId} tabIndex={-1}>
          {record.title}
        </h3>
        {record.named && record.leader && (
          <p className="disco-liner-by">{record.leader.name}</p>
        )}
        <p className="disco-liner-sub">
          {formatSentence(record)}, {span(record.first, record.last)}. Catalogue
          MS {record.cat}.{' '}
          {chapter
            ? 'A life chapter you named.'
            : record.named
              ? 'An era you named.'
              : 'An era the app observed.'}
        </p>
        {pressing && archiveEnd && (
          <p className="disco-liner-open">
            Still pressing. The archive runs to {dayText(archiveEnd)}, and this
            record stays open until your listening turns again.
          </p>
        )}
        {chapter?.note && <p className="disco-liner-note">{chapter.note}</p>}
      </header>
      <dl className="disco-facts">
        {exact ? (
          <>
            <div>
              <dt>Listens in this chapter</dt>
              <dd>
                <b>{number(exact.events)}</b>
                <small>
                  on its own days; {number(record.events)} in its months
                </small>
              </dd>
            </div>
            <div>
              <dt>Hours</dt>
              <dd>
                <b>{wholeHours(exact.measured_ms)}</b>
                <small>measured, on its own days</small>
              </dd>
            </div>
          </>
        ) : (
          <>
            <div>
              <dt>Listens in {chapter ? 'its months' : `this ${what}`}</dt>
              <dd>
                <b>{number(record.events)}</b>
                <small>
                  all artists, {number(Math.round(record.events / count))} a
                  month
                </small>
              </dd>
            </div>
            <div>
              <dt>Hours</dt>
              <dd>
                <b>{wholeHours(record.measured_ms)}</b>
                <small>
                  {wholeHours(record.measured_ms / count)} a month, measured
                </small>
              </dd>
            </div>
          </>
        )}
        {record.leader ? (
          <>
            <div>
              <dt>Months led</dt>
              <dd>
                <b>
                  {record.led} of {count}
                </b>
                <small>
                  {record.leader.name}: {number(record.leaderEvents)} listens
                  across its months
                </small>
              </dd>
            </div>
            {share && (
              <div>
                <dt>Share in months led</dt>
                <dd>
                  <b>{percent(share.share)}</b>
                  <small>
                    peak {percent(share.peak)} in {monthLong(share.peakMonth)}
                  </small>
                </dd>
              </div>
            )}
          </>
        ) : (
          <div>
            <dt>Leader</dt>
            <dd>
              <b>None</b>
              <small>no listening recorded in these months</small>
            </dd>
          </div>
        )}
      </dl>
      {chapter && (
        <div className="disco-sound">
          <p className="disco-kicker">A chapter in sound</p>
          {!report ? (
            <p>
              No listening recorded on this chapter’s days in this selection.
            </p>
          ) : !report.data ? (
            <QueryFeedback query={report} label="Calculating chapter…" />
          ) : (
            <>
              <p>
                {sentence(report.data.summary.events, 'event')} ·{' '}
                {measured(report.data.summary.measured_ms)}, {chapter.from_day}{' '}
                to {chapter.to_day}
              </p>
              <p>
                Leading artists:{' '}
                {report.data.artists
                  .slice(0, 5)
                  .map((artist) => artist.name)
                  .join(', ') || 'None recorded'}
              </p>
              {!!report.data.artists?.length && (
                <div
                  className="disco-artists"
                  aria-label="Leading artists in this chapter"
                >
                  {report.data.artists.slice(0, 5).map((artist) =>
                    artist.key && openEntity ? (
                      <button
                        type="button"
                        key={artist.key}
                        className="disco-artist-button"
                        onClick={() =>
                          openEntity({
                            kind: 'artist',
                            item: {
                              key: artist.key,
                              name: artist.name,
                              catalog: artist.catalog,
                            },
                          })
                        }
                      >
                        <span aria-hidden="true">
                          <Artwork
                            item={artist.catalog}
                            name={artist.name}
                            artist
                            artistKey={artist.key}
                            linked={false}
                          />
                        </span>
                        <span>{artist.name}</span>
                      </button>
                    ) : (
                      <div key={artist.key ?? artist.name}>
                        <Artwork
                          item={artist.catalog}
                          name={artist.name}
                          artist
                          artistKey={artist.key ?? undefined}
                        />
                        <span>{artist.name}</span>
                      </div>
                    ),
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
      {record.guests.length > 0 && (
        <p className="disco-feat">
          <b>Featuring</b>{' '}
          {joinNames(
            record.guests.map((g) => `${g.name} (${listMonths(g.months)})`),
          )}
        </p>
      )}
      {sides.length > 1 && (
        <div
          className="disco-sides"
          role="group"
          aria-label="Sides of the record"
        >
          {sides.map((s, k) => (
            <button
              key={s.letter}
              type="button"
              className="disco-side"
              aria-pressed={s === shown}
              onClick={() => {
                setChosen(k);
                setPicked(true);
              }}
            >
              Side {s.letter}, {s.year}
            </button>
          ))}
        </div>
      )}
      {shown && (
        <table className="disco-tracks">
          <caption className="sr-only">
            Side {shown.letter}, {shown.year}
          </caption>
          <thead>
            <tr>
              <th scope="col" className="disco-num">
                No.
              </th>
              <th scope="col">Month</th>
              <th scope="col">Leader’s share</th>
              <th scope="col" className="disco-r disco-plays">
                Listens
              </th>
              <th scope="col" className="disco-r">
                Time, h:mm<span className="sr-only">, hours and minutes</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.tracks.map(({ month, index: at }, k) => {
              const playing = running && at === index;
              const guest =
                !!month.leader &&
                !!record.leader &&
                month.leader.key !== record.leader.key;
              return (
                <tr key={month.month} data-playing={playing ? '' : undefined}>
                  <td className="disco-num">
                    {playing ? (
                      <>
                        <span className="disco-eq">
                          <Equalizer share={1} bars={3} />
                        </span>
                        <span className="sr-only">Playing, track {k + 1}</span>
                      </>
                    ) : (
                      k + 1
                    )}
                  </td>
                  <td className="disco-when">
                    <b>{monthName(month.month)}</b>
                    {!month.leader ? (
                      <small>No listening</small>
                    ) : guest ? (
                      <small>feat. {month.leader.name}</small>
                    ) : !record.leader ? (
                      <small>{month.leader.name}</small>
                    ) : null}
                  </td>
                  <td>
                    <span className="disco-share">
                      <span
                        className="disco-share-bar"
                        aria-hidden="true"
                        style={
                          {
                            '--s': month.leader?.share ?? 0,
                            '--g': monthColor(month),
                          } as CSSProperties
                        }
                      />
                      {month.leader ? percent(month.leader.share) : '—'}
                    </span>
                  </td>
                  <td className="disco-r disco-plays">
                    {number(month.events)}
                  </td>
                  <td className="disco-r">{clock(month.measured_ms)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <div className="disco-liner-actions">
        <button
          type="button"
          className="disco-button"
          aria-expanded={!!draft}
          onClick={() => (draft ? onCancel() : onEdit(initial))}
        >
          {chapter ? 'Edit chapter' : 'Name this record'}
        </button>
        {chapter && onFilterChapter && (
          <button
            type="button"
            className="disco-button"
            onClick={() => onFilterChapter(chapter.from_day, chapter.to_day)}
          >
            Filter views by chapter
          </button>
        )}
        {chapter && (
          <InlineConfirm
            triggerLabel="Delete chapter"
            triggerClassName="disco-danger"
            prompt={
              chapter.title
                ? `Delete “${chapter.title}”?`
                : 'Delete this chapter?'
            }
            description="Its private notes and date span will be permanently removed. Your listening history stays intact."
            confirmLabel="Delete permanently"
            pendingLabel="Deleting…"
            disabled={saving}
            resetKey={`${chapter.id}:${Boolean(draft)}`}
            onConfirm={() => onDelete(chapter.id)}
          />
        )}
      </div>
      {draft && (
        <ChapterForm
          draft={draft}
          onChange={onDraft}
          submitLabel={chapter ? 'Save changes' : 'Add chapter'}
          saving={saving}
          onSubmit={onSave}
          onCancel={onCancel}
        />
      )}
      {error && (
        <p role="alert" className="ui-notice is-error">
          {error}
        </p>
      )}
      {previous && (
        <details className="disco-compare">
          <summary>Compare with the record before</summary>
          <CompareTable previous={previous} record={record} />
          <button
            type="button"
            className="disco-button"
            onClick={() => {
              const before = recordDays(previous);
              onCompare({
                earlier_from: before.from,
                earlier_to: before.to,
                later_from: days.from,
                later_to: days.to,
              });
            }}
          >
            Open in Compare eras
          </button>
        </details>
      )}
    </article>
  );
}

const CompareTable = memo(function CompareTable({
  previous,
  record,
}: {
  previous: PressedRecord;
  record: PressedRecord;
}) {
  const per = (r: PressedRecord, value: number) =>
    number(Math.round(value / r.months.length));
  const share = (r: PressedRecord) => {
    const s = leadShare(r);
    return s ? percent(s.share) : 'None';
  };
  const rows: [string, string, string][] = [
    ['Months', String(previous.months.length), String(record.months.length)],
    [
      'Listens per month',
      per(previous, previous.events),
      per(record, record.events),
    ],
    [
      'Hours per month',
      per(previous, previous.measured_ms / 3600000),
      per(record, record.measured_ms / 3600000),
    ],
    ['Leader’s share, months led', share(previous), share(record)],
  ];
  return (
    <table>
      <thead>
        <tr>
          <th scope="col">
            <span className="sr-only">Measure</span>
          </th>
          <th scope="col">
            MS {previous.cat}, {previous.title}
          </th>
          <th scope="col">MS {record.cat}, this record</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, a, b]) => (
          <tr key={label}>
            <th scope="row">{label}</th>
            <td>{a}</td>
            <td>{b}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
});
