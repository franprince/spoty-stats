import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { navigation } from '../../navigation';
import type { StoryMedia } from '../../shared/listening-stories';
import type { ChapterSummary } from '../../shared/types';
import type { LifeChapter } from '../../shared/explore';
import { isAllHistory } from '../filters/selection-label';
import { MomentReplay } from '../motion/MomentReplay';
import { useMotionPreference } from '../motion/motion-preference';
import { Shelf, type ShelfLegend } from '../motion/Shelf';
import { useMoment } from '../motion/useMoment';
import { QueryFeedback } from '../QueryFeedback';
import {
  EmptySelectionState,
  InlineConfirm,
  filtersFromQuery,
  type ActiveFilteredViewProps,
} from '../ui';
import { ChapterForm } from './discography/ChapterForm';
import { NEW_CHAPTER, type ChapterDraft } from './discography/draft';
import {
  monthLong,
  plural,
  recordColor,
  spineLabel,
  spineYears,
} from './discography/copy';
import { Deck } from './discography/Deck';
import {
  pressRecords,
  readChapters,
  readStories,
  spineUnits,
  type ShelfChapter,
} from './discography/eras';
import { Liner, type ComparePeriods } from './discography/Liner';
import { useNeedle } from './discography/useNeedle';
import './discography/discography.css';

export type { ComparePeriods } from './discography/Liner';

const EMPTY_MEDIA: Record<string, StoryMedia> = {};

const LEGEND: ShelfLegend = {
  title: 'Thicker spine, longer era',
  items: [
    { label: 'Single, 1–2 months', units: spineUnits(2), short: true },
    { label: 'EP, 3–5 months', units: spineUnits(4) },
    { label: 'LP, 6–23 months', units: spineUnits(12) },
    { label: 'Double LP, 24–35', units: spineUnits(30) },
    { label: 'Box set, 36 or more', units: spineUnits(40) },
  ],
};

const chaptersCapabilities = navigation
  .find((item) => item.id === 'explore')!
  .sections.find((item) => item.id === 'chapters')!.view.filters;

/**
 * Explore › Life chapters as the Discography (proposal 05): the selection's
 * eras as records on a shelf, oldest first. Every life chapter is a record;
 * the months no chapter covers are the eras Listening stories observed, cut
 * at its turning points and titled by their era names. Pull a record and it
 * plays on the deck, a groove per month, with its liner notes beside it,
 * where a record is named, edited or deleted as a life chapter.
 */
export function LifeChapters({
  active,
  query,
  filters,
  archive,
  recovery,
  chapter: controlledChapter,
  onChapterChange,
  onCompare,
  onFilterChapter,
}: ActiveFilteredViewProps & {
  chapter?: string;
  onChapterChange?: (chapterId: string | null) => void;
  onCompare?: (periods: ComparePeriods) => void;
  onFilterChapter?: (from: string, to: string) => void;
}) {
  const client = useQueryClient();
  const { reducedMotion } = useMotionPreference();
  // Compact eras endpoint under the shared listening-stories prefix; a
  // Stories response already cached carries the same eras, so it seeds them.
  const storiesKey = ['listening-stories', query];
  const stories = useQuery({
    queryKey: ['listening-stories', query, 'eras'],
    queryFn: ({ signal }) =>
      api<unknown>('/api/listening-stories/eras?' + query, { signal }),
    enabled: active,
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
  });
  const chapters = useQuery({
    queryKey: ['chapters'],
    queryFn: () => api<{ chapters: LifeChapter[] }>('/api/chapters'),
    enabled: active,
  });
  const read = useMemo(() => readStories(stories.data), [stories.data]);
  const chapterList = useMemo(
    () => readChapters(chapters.data),
    [chapters.data],
  );
  const { records, outside } = useMemo(
    () =>
      pressRecords({
        months: read?.months ?? [],
        turns: read?.turns ?? [],
        names: read?.names ?? {},
        chapters: chapterList,
      }),
    [read, chapterList],
  );
  const settled =
    (stories.isSuccess || stories.isError) &&
    (chapters.isFetched || chapters.isError);
  // The open record, over All history only: the latest era, or a chapter
  // still open on the archive's last day.
  const latest = useMemo(
    () =>
      records
        .filter(
          (r) =>
            !r.chapter ||
            (!!read?.to && r.chapter.to_day.slice(0, 10) >= read.to),
        )
        .reduce<(typeof records)[number] | null>(
          (best, r) => (!best || r.last >= best.last ? r : best),
          null,
        ),
    [records, read?.to],
  );
  const nowId =
    isAllHistory(query) && read?.months.length ? (latest?.id ?? null) : null;
  const shelfSpines = useMemo(
    () =>
      records.map((record) => ({
        id: record.id,
        cat: record.cat,
        title: record.title,
        years: spineYears(record.first, record.last),
        label: spineLabel(record, record.id === nowId),
        color: recordColor(record),
        units: spineUnits(record.months.length),
        short: record.format === 'single',
        pressing: record.id === nowId,
      })),
    [records, nowId],
  );
  const most = useMemo(
    () => Math.max(0, ...(read?.months ?? []).map((m) => m.events)),
    [read],
  );
  const isChapterControlled = controlledChapter !== undefined;
  const [localPulled, setLocalPulled] = useState<string | null>(null);
  const pulled = isChapterControlled ? controlledChapter || null : localPulled;
  const selectPulled = useCallback(
    (next: string | null) => {
      if (!isChapterControlled) setLocalPulled(next);
      onChapterChange?.(next);
    },
    [isChapterControlled, onChapterChange],
  );
  const current =
    records.find((r) => r.id === pulled) ??
    records.find((r) => r.id === nowId) ??
    records[records.length - 1] ??
    null;
  const at = current ? records.indexOf(current) : -1;
  const [entered, setEntered] = useState(false);
  const [saving, setSaving] = useState(false);
  // The record's form and the add form each show their own failure.
  const [error, setError] = useState('');
  const [addError, setAddError] = useState('');
  // Drafts live here, so they survive switching tools: one for a new
  // chapter on any days, one for the form open on a record.
  const [adding, setAdding] = useState(false);
  const [addDraft, setAddDraft] = useState(NEW_CHAPTER);
  const [edit, setEdit] = useState<{
    record: string;
    draft: ChapterDraft;
  } | null>(null);
  const needle = useNeedle();
  const root = useRef<HTMLElement>(null);
  const addTriggerRef = useRef<HTMLButtonElement>(null);
  const addPanelRef = useRef<HTMLElement>(null);
  const addHeadingRef = useRef<HTMLHeadingElement>(null);
  // Where focus goes once a save or delete has redrawn the shelf: the
  // record's title, or '*' for whichever record is then on the deck.
  const focusNext = useRef<string | null>(null);
  // The moment waits for both requests, so it never plays a shelf of
  // chapters that the eras then rearrange.
  const moment = useMoment('explore-discography', root, {
    ready: active && settled && records.length > 0,
  });
  // The moment plays the open record once; Replay plays it again.
  const autoId =
    active && settled && moment.state === 'play' ? current?.id : undefined;
  const autoCount = current?.months.length ?? 0;
  const play = needle.play;
  useEffect(() => {
    if (!autoId) return;
    const timer = window.setTimeout(() => play(autoId, autoCount), 0);
    return () => window.clearTimeout(timer);
  }, [autoId, autoCount, play]);
  // Leaving the tab lifts the needle.
  const lift = needle.lift;
  useEffect(() => {
    if (!active) return;
    return () => lift();
  }, [active, lift]);
  // So does its record leaving the deck: a new period, a deleted chapter.
  const shownId = current?.id;
  const needleRecord = needle.record;
  useEffect(() => {
    if (needleRecord && needleRecord !== shownId) lift();
  }, [needleRecord, shownId, lift]);
  useEffect(() => {
    const want = focusNext.current;
    if (!want || (want !== '*' && shownId !== want)) return;
    focusNext.current = null;
    root.current
      ?.querySelector<HTMLElement>(
        shownId ? '.disco-liner:not(.disco-add) h3' : '.disco-add h3',
      )
      ?.focus();
  }, [shownId, records]);
  const focusAddPanel = useEffectEvent(() => {
    addHeadingRef.current?.focus({ preventScroll: true });
    const panel = addPanelRef.current;
    const box = panel?.getBoundingClientRect();
    if (panel && box && (box.top < 0 || box.bottom > window.innerHeight))
      panel.scrollIntoView?.({
        block: 'nearest',
        behavior: reducedMotion ? 'auto' : 'smooth',
      });
  });
  useEffect(() => {
    if (!adding) return;
    focusAddPanel();
  }, [adding, addDraft.id]);

  const chapter = current?.chapter ?? null;
  const chapterQuery = new URLSearchParams(query);
  // A chapter's own report, on its days within the selection's counted
  // days. Records are shelved by month, so those days can miss each other.
  let reportable = !!chapter;
  if (chapter) {
    const from =
      read?.from && read.from > chapter.from_day ? read.from : chapter.from_day;
    const to = read?.to && read.to < chapter.to_day ? read.to : chapter.to_day;
    reportable = from <= to;
    chapterQuery.set('range', 'custom');
    chapterQuery.set('from', from);
    chapterQuery.set('to', to);
  }
  const chapterReport = useQuery({
    queryKey: ['chapter-report', chapterQuery.toString()],
    queryFn: ({ signal }) =>
      api<ChapterSummary>('/api/chapter-summary?' + chapterQuery, { signal }),
    enabled: active && settled && reportable,
  });

  async function save(draft: ChapterDraft, from: 'add' | 'record') {
    const fail = from === 'add' ? setAddError : setError;
    setSaving(true);
    fail('');
    try {
      const saved = await api<LifeChapter>('/api/chapters', {
        method: 'POST',
        body: JSON.stringify({ ...draft, id: draft.id || undefined }),
      });
      await client.invalidateQueries({ queryKey: ['chapters'] });
      // Pulled once the shelf has it, then its title takes the focus.
      selectPulled(`chapter:${saved.id}`);
      focusNext.current = `chapter:${saved.id}`;
      if (from === 'add') {
        setAddDraft(NEW_CHAPTER);
        setAdding(false);
      } else setEdit(null);
      return true;
    } catch (problem) {
      fail(
        problem instanceof Error ? problem.message : 'Could not save chapter.',
      );
      return false;
    } finally {
      setSaving(false);
    }
  }
  async function remove(id: string, from: 'add' | 'record') {
    const fail = from === 'add' ? setAddError : setError;
    setSaving(true);
    fail('');
    try {
      await api('/api/chapters', {
        method: 'DELETE',
        body: JSON.stringify({ id }),
      });
      await client.invalidateQueries({ queryKey: ['chapters'] });
      selectPulled(null);
      setEdit(null);
      if (from === 'add') {
        setAddDraft(NEW_CHAPTER);
        setAdding(false);
      }
      focusNext.current = '*';
    } catch (problem) {
      fail(
        problem instanceof Error
          ? problem.message
          : 'Could not delete chapter.',
      );
    } finally {
      setSaving(false);
    }
  }
  /** A chapter off the shelf opens in the add panel, to edit or delete. */
  function editOutside(item: ShelfChapter) {
    setAddDraft({ ...item });
    setAddError('');
    setAdding(true);
  }
  const pull = useCallback(
    (id: string) => {
      const record = records.find((r) => r.id === id);
      if (!record) return;
      selectPulled(id);
      setEntered(true);
      setError('');
      setEdit((prev) => (prev?.record === id ? prev : null));
      play(id, record.months.length);
      // The deck comes into view, above the shelf on a phone.
      const stage = root.current?.querySelector('.disco-stage');
      const box = stage?.getBoundingClientRect();
      if (stage && box && (box.top < 0 || box.bottom > window.innerHeight))
        stage.scrollIntoView?.({
          block: 'nearest',
          behavior: reducedMotion ? 'auto' : 'smooth',
        });
    },
    [records, selectPulled, play, reducedMotion],
  );

  if (!active) return null;
  const months = read?.months ?? [];
  const color = current ? recordColor(current) : 'var(--line)';
  const pressing = !!current && current.id === nowId;
  // With nothing on the shelf, the way in is a chapter of your own.
  const empty = settled && !records.length;
  return (
    <>
      <QueryFeedback
        query={stories}
        label="Reading your archive…"
        layout="cards"
      />
      {chapters.isError && (
        <QueryFeedback query={chapters} label="Reading your chapters…" />
      )}
      <section
        ref={root}
        className="disco"
        aria-labelledby="disco-title"
        data-moment={moment.state}
      >
        <div className="disco-head">
          <h2 className="sr-only" id="disco-title">
            Your discography
          </h2>
          <div className="disco-lede">
            <p>
              {records.length ? (
                <>
                  <strong>{plural(records.length, 'record')}</strong> pressed
                  from{' '}
                  {months.length
                    ? `${plural(months.length, 'month')} of listening, ${monthLong(months[0].month)} to ${monthLong(months[months.length - 1].month)}`
                    : 'your life chapters'}
                  . Pull a record off the shelf to play it: every groove is a
                  month.
                </>
              ) : settled ? (
                'No records yet: there is no listening in this selection.'
              ) : (
                'Pressing your records…'
              )}
              {chapters.isSuccess && !chapterList.length && (
                <> No chapters yet: name a record to keep it as one.</>
              )}
            </p>
            {outside.length > 0 && (
              <p>
                Not on this shelf, outside these months:{' '}
                {outside.map((item, k) => (
                  <span key={item.id}>
                    {k > 0 && ', '}
                    <button
                      type="button"
                      className="ui-button is-text"
                      onClick={() => editOutside(item)}
                    >
                      {item.title}
                    </button>
                  </span>
                ))}
                .
              </p>
            )}
            <div className="disco-head-actions">
              <button
                ref={addTriggerRef}
                type="button"
                className="disco-button"
                aria-expanded={adding && !addDraft.id}
                onClick={() => {
                  // From an outside chapter's edit, start a new one.
                  if (addDraft.id) {
                    setAddDraft(NEW_CHAPTER);
                    setAdding(true);
                  } else if (adding) {
                    setAdding(false);
                    addTriggerRef.current?.focus();
                  } else {
                    setAdding(true);
                  }
                  setAddError('');
                }}
              >
                Add a chapter
              </button>
              {records.length > 0 && <MomentReplay moment={moment} />}
            </div>
          </div>
        </div>

        {empty && !stories.isError && (
          <EmptySelectionState
            className="disco-shelf"
            headingLevel={3}
            filters={filters ?? filtersFromQuery(query)}
            capabilities={chaptersCapabilities}
            archive={archive}
            recovery={recovery}
          />
        )}

        {settled && records.length > 0 && (
          <Shelf
            className="disco-shelf"
            spines={shelfSpines}
            pulled={current?.id ?? null}
            onPull={pull}
            label="Records, oldest first"
            legend={LEGEND}
          />
        )}

        <details className="disco-rule">
          <summary>How a record is pressed</summary>
          <ol>
            <li>
              Every life chapter is a record, from its first day to its last.
            </li>
            <li>
              The months no chapter covers are split where Listening stories
              sees your listening turn. Each stretch between two turns is a
              record.
            </li>
            <li>
              A record takes the name you gave its era in Listening stories,
              otherwise the artist you played most across it. Artists you
              grouped count as one.
            </li>
            <li>
              Every groove is a month, as long as that month’s top artist’s
              share of your listens.
            </li>
            <li>
              Length sets the format: single 1–2 months, EP 3–5, LP 6–23, double
              LP 24–35, box set 36 or more.
            </li>
          </ol>
        </details>

        {adding && (
          <article ref={addPanelRef} className="disco-liner disco-add">
            <h3 ref={addHeadingRef} tabIndex={-1}>
              {addDraft.id ? 'Edit chapter' : 'Add a chapter'}
            </h3>
            <p className="disco-liner-sub">
              Name a period of your life, on any days, and its music becomes a
              record on this shelf. Notes are private and kept in full archive
              backups.
            </p>
            <ChapterForm
              key={addDraft.id}
              draft={addDraft}
              onChange={setAddDraft}
              submitLabel={addDraft.id ? 'Save changes' : 'Add chapter'}
              saving={saving}
              onSubmit={(draft) => void save(draft, 'add')}
              onCancel={() => {
                setAdding(false);
                addTriggerRef.current?.focus();
              }}
            />
            {addDraft.id && (
              <div className="disco-liner-actions">
                <InlineConfirm
                  triggerLabel="Delete chapter"
                  triggerClassName="disco-danger"
                  prompt={
                    addDraft.title
                      ? `Delete “${addDraft.title}”?`
                      : 'Delete this chapter?'
                  }
                  description="Its private notes and date span will be permanently removed. Your listening history stays intact."
                  confirmLabel="Delete permanently"
                  pendingLabel="Deleting…"
                  disabled={saving}
                  resetKey={addDraft.id}
                  onConfirm={() => remove(addDraft.id, 'add')}
                />
              </div>
            )}
            {addError && (
              <p role="alert" className="ui-notice is-error">
                {addError}
              </p>
            )}
          </article>
        )}

        {settled && current && (
          <>
            <Deck
              record={current}
              color={color}
              media={read?.media ?? EMPTY_MEDIA}
              most={most}
              pressing={pressing}
              entered={entered}
              index={needle.record === current.id ? needle.index : -1}
              running={needle.running && needle.record === current.id}
              canPlay={!reducedMotion}
              onPlay={() => play(current.id, current.months.length)}
              onLift={lift}
              status={`On the deck: ${spineLabel(current, pressing)}.`}
              exact={chapter ? chapterReport.data?.summary : undefined}
            />
            <Liner
              key={current.id}
              record={current}
              color={color}
              pressing={pressing}
              archiveEnd={read?.to ?? null}
              index={needle.record === current.id ? needle.index : -1}
              running={needle.running && needle.record === current.id}
              previous={at > 0 ? records[at - 1] : null}
              report={chapter && reportable ? chapterReport : null}
              saving={saving}
              error={error}
              draft={edit?.record === current.id ? edit.draft : null}
              onEdit={(draft) => setEdit({ record: current.id, draft })}
              onDraft={(draft) => setEdit({ record: current.id, draft })}
              onCancel={() => setEdit(null)}
              onSave={(draft) => void save(draft, 'record')}
              onDelete={(id) => remove(id, 'record')}
              onCompare={(periods) => onCompare?.(periods)}
              onFilterChapter={onFilterChapter}
            />
          </>
        )}
      </section>
    </>
  );
}
