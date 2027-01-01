import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  homeTimelineQuery,
  type HomeMonth,
  type HomeTimelineWall,
} from '../../shared/home-timeline';
import type { StoryMedia } from '../../shared/listening-stories';
import { api } from '../../api';
import { useReadOnly } from '../../read-only';
import { QueryFeedback } from '../QueryFeedback';
import { useShown } from '../use-shown';
import { identityColor } from '../motion/identityColor';
import { Sleeve } from '../motion/Sleeve';
import { ArtistThumbnail } from '../artwork/ArtistArt';
import { monthShort, pct, tileLabel } from './format';
import type { TimelineNames } from './names-types';
import { coversWhole, wallYears, type WallMonth } from './wall-data';
import './record-wall.css';

/** A long archive opens on its latest years. */
const FIRST_YEARS = 6;
const KEY = [
  ['partial', 'Dashed: partial month'],
  ['few', 'Faded: few listens, shares can swing'],
  ['none', 'Hatched: no listening recorded'],
] as const;

/** A column's place in the six-wide layout, 1 to 6. */
const sixWide = (column: number) => ((column - 1) % 6) + 1;
const monthAt = (year: string, column: number) =>
  `${year}-${String(column).padStart(2, '0')}`;

/**
 * The record wall: every month of the whole history at once, one tile per
 * year, newest first, whatever period the deck shows. A month is its
 * leader's sleeve with their record standing out of it by their share, and
 * the months the deck's period lists stand on a shaded lane. Choosing a month
 * hands it to Home with whether the period covers all of it; the arrow keys
 * only move along the wall.
 */
export function RecordWall({
  query,
  shared,
  activeMonth,
  deck,
  period,
  selected,
  names,
  opened,
  onOpen,
  onChoose,
}: {
  /** The wall's own query: wallQuery(the deck's query). */
  query: string;
  /** The deck asks with the same query, so the wall never waits to ask. */
  shared: boolean;
  /** Active month for the shared Home overview query, if any. */
  activeMonth?: string | null;
  /** The months of the deck's answer; null while it has none. */
  deck: HomeMonth[] | null;
  /** The picked period's name outside All history, else null. */
  period: string | null;
  /** The month on the deck. */
  selected: string | null;
  names?: TimelineNames | null;
  /** All years are shown. */
  opened: boolean;
  onOpen: () => void;
  /** `whole`: the period covers the whole of that month. */
  onChoose: (month: string, whole: boolean) => void;
}) {
  const headingId = useId();
  const hintId = useId();
  const readOnly = !!useReadOnly();
  const { ref, shown } = useShown<HTMLElement>();
  const client = useQueryClient();
  const overviewMonth = activeMonth ?? selected;
  const overviewMonthRef = useRef(overviewMonth);
  useEffect(() => {
    overviewMonthRef.current = overviewMonth;
  }, [overviewMonth]);
  const timeline = useQuery({
    queryKey: shared
      ? ['home-timeline', query]
      : ['home-timeline', 'wall', query],
    queryFn: ({ signal }) =>
      api<HomeTimelineWall>(
        '/api/home-timeline?' +
          homeTimelineQuery(query, {
            view: shared ? 'overview' : 'wall',
            month: shared ? (overviewMonthRef.current ?? undefined) : undefined,
          }),
        { signal },
      ),
    initialData: shared
      ? undefined
      : () => {
          const state = client.getQueryState<HomeTimelineWall>([
            'home-timeline',
            query,
          ]);
          return state && !state.isInvalidated ? state.data : undefined;
        },
    initialDataUpdatedAt: shared
      ? undefined
      : () => {
          const state = client.getQueryState(['home-timeline', query]);
          return state && !state.isInvalidated && state.data !== undefined
            ? state.dataUpdatedAt
            : undefined;
        },
    enabled: shared || shown,
    staleTime: Infinity,
  });
  // The month holding focus while focus is on the wall.
  const [focused, setFocused] = useState<string | null>(null);
  // "Show all" leaves with its click, so focus goes to the first month it
  // brought in, once that month is drawn.
  const arriving = useRef<string | null>(null);
  useEffect(() => {
    const month = arriving.current;
    if (!opened || !month) return;
    arriving.current = null;
    ref.current
      ?.querySelector<HTMLElement>(`button[data-month="${month}"]`)
      ?.focus();
  }, [opened, ref]);
  const data = timeline.data;
  const months = data?.months;
  const hasListening = useMemo(
    () => !!months?.some((m) => m.events > 0),
    [months],
  );
  const years = useMemo(
    () => (months && hasListening ? wallYears(months) : []),
    [months, hasListening],
  );
  const shownYears = useMemo(
    () => (opened ? years : years.slice(0, FIRST_YEARS)),
    [opened, years],
  );
  // The drawn months with listening, in time order: the arrow keys' path.
  const drawn = useMemo(
    () =>
      shownYears
        .flatMap((year) => year.months)
        .filter((m) => m.data.events > 0)
        .map((m) => m.month)
        .sort(),
    [shownYears],
  );
  const lane = useMemo(
    () => new Set(period ? (deck ?? []).map((m) => m.month) : []),
    [period, deck],
  );
  // The key names the lane only while some drawn month stands on it.
  const laneShown = useMemo(
    () => shownYears.some((year) => year.months.some((m) => lane.has(m.month))),
    [shownYears, lane],
  );
  const labels = useMemo(() => {
    const map = new Map<string, string>();
    for (const year of shownYears) {
      for (const m of year.months) {
        map.set(m.month, tileLabel(m.data) + (names?.label(m.month) ?? ''));
      }
    }
    return map;
  }, [shownYears, names]);
  const handleFocus = useCallback((month: string) => {
    setFocused(month);
  }, []);
  const handleChoose = useCallback(
    (month: HomeMonth) => {
      onChoose(month.month, coversWhole(deck, month));
    },
    [deck, onChoose],
  );
  // On the deck's own answer, the deck's loading and error states speak for
  // it: the wall adds no second skeleton and no second alert.
  if (!data && shared) return null;
  if (!data)
    return (
      <section ref={ref} className="home-wall" data-waiting="">
        <QueryFeedback query={timeline} label="Hanging the record wall…" />
      </section>
    );
  if (!hasListening) return null;

  const stop =
    (focused && drawn.includes(focused) && focused) ||
    (selected && drawn.includes(selected) && selected) ||
    drawn.at(-1);
  const move = (event: KeyboardEvent<HTMLElement>) => {
    // Held with a modifier, the keys are the browser's (Alt+Left is Back).
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    const at = drawn.indexOf((event.target as HTMLElement).dataset.month ?? '');
    const to = new Map([
      ['ArrowLeft', at - 1],
      ['ArrowRight', at + 1],
      ['Home', 0],
      ['End', drawn.length - 1],
    ]).get(event.key);
    if (at < 0 || to === undefined) return;
    event.preventDefault();
    const month = drawn[Math.min(drawn.length - 1, Math.max(0, to))];
    ref.current
      ?.querySelector<HTMLElement>(`button[data-month="${month}"]`)
      ?.focus();
  };
  const leave = (event: FocusEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setFocused(null);
  };

  return (
    <section ref={ref} className="home-wall" aria-labelledby={headingId}>
      <div className="home-section-head">
        <h2 id={headingId}>Every month since {years[years.length - 1].year}</h2>
        <p>
          The artist who led each month. The record stands out of its sleeve by
          their share of that month's listens, so a taller record is a bigger
          lead. This wall always shows{' '}
          {readOnly ? 'the whole shared history' : 'your whole history'}.
        </p>
      </div>
      <p id={hintId} className="sr-only">
        Use the arrow keys to move between months. Enter opens a month on the
        deck.
      </p>
      <div
        className="home-wall-years"
        role="group"
        aria-label="Months by year, newest first"
        aria-describedby={hintId}
        onKeyDown={move}
        onBlur={leave}
      >
        {shownYears.map((year) => {
          const yearId = `${headingId}-${year.year}`;
          return (
            <section
              key={year.year}
              className="home-wall-year"
              aria-labelledby={yearId}
              style={
                {
                  '--wall-tallest': year.tallest,
                  ...(year.leader && {
                    '--wall-light': identityColor(year.leader.key),
                  }),
                } as CSSProperties
              }
            >
              <div className="home-wall-head">
                <h3 id={yearId}>{year.year}</h3>
                {year.leader && (
                  <p>
                    <b>{year.leader.name}</b> led {year.leader.months} of{' '}
                    {year.counted} {year.counted === 1 ? 'month' : 'months'}
                  </p>
                )}
              </div>
              <div className="home-wall-grid">
                {year.months.map((m) => {
                  const onLane = lane.has(m.month);
                  return (
                    <WallSlot
                      key={m.month}
                      month={m}
                      media={data.media}
                      label={labels.get(m.month) ?? ''}
                      pressed={m.month === selected}
                      tabbable={m.month === stop}
                      onLane={onLane}
                      laneStart={
                        onLane && !lane.has(monthAt(year.year, m.column - 1))
                      }
                      laneEnd={
                        onLane && !lane.has(monthAt(year.year, m.column + 1))
                      }
                      onFocus={handleFocus}
                      onChoose={handleChoose}
                    />
                  );
                })}
                {year.bands.map((band) => (
                  <span
                    key={band.start}
                    className="home-wall-band"
                    aria-hidden="true"
                    title={band.name}
                    data-joins={band.joins ? '' : undefined}
                    style={
                      {
                        '--wall-band': identityColor(band.key),
                        '--wall-start': band.start,
                        '--wall-start-6': sixWide(band.start),
                        '--wall-span': band.span,
                        '--wall-row-6': band.half * 2,
                      } as CSSProperties
                    }
                  >
                    {band.name}
                  </span>
                ))}
              </div>
            </section>
          );
        })}
      </div>
      {!opened && years.length > FIRST_YEARS && (
        <button
          type="button"
          className="home-play home-wall-more"
          onClick={() => {
            arriving.current =
              years
                .slice(FIRST_YEARS)
                .flatMap((year) => year.months)
                .find((m) => m.data.events > 0)?.month ?? null;
            onOpen();
          }}
        >
          Show all {years.length} years
        </button>
      )}
      <ul className="home-wall-key" aria-label="Wall key">
        {[
          ...(period && laneShown
            ? [['lane', `Shaded: ${period}, the period on the deck`] as const]
            : []),
          ...KEY,
        ].map(([swatch, text]) => (
          <li key={swatch}>
            <span
              className="home-wall-swatch"
              data-swatch={swatch}
              aria-hidden="true"
            />
            {text}
          </li>
        ))}
      </ul>
      {data.truncated && (
        <p className="home-wall-note">The wall shows the latest 240 months.</p>
      )}
    </section>
  );
}

/**
 * One month's column: a button holding the leader's sleeve and its caption,
 * or, with no listening, the same shape as an image. A month without a known
 * leader has an empty case and no record.
 */
const WallSlot = memo(function WallSlot({
  month: m,
  media,
  label,
  pressed,
  tabbable,
  onLane,
  laneStart,
  laneEnd,
  onFocus,
  onChoose,
}: {
  month: WallMonth;
  media: Record<string, StoryMedia>;
  label: string;
  pressed: boolean;
  tabbable: boolean;
  /** On the period's lane, and whether it starts or ends a run there. */
  onLane: boolean;
  laneStart: boolean;
  laneEnd: boolean;
  onFocus: (month: string) => void;
  onChoose: (month: HomeMonth) => void;
}) {
  const body = (
    <>
      <span className="home-wall-case">
        {m.lead ? (
          <Sleeve
            size="100%"
            record="up"
            rise={m.share}
            pressing={identityColor(m.lead.key)}
            art={
              <ArtistThumbnail
                media={media['artist:' + m.lead.key]}
                name={m.lead.name}
                artistKey={m.lead.key}
                width="96px"
              />
            }
          />
        ) : (
          <span className="home-wall-blank" />
        )}
      </span>
      <span className="home-wall-caption" aria-hidden="true">
        <span className="home-wall-month">{monthShort(m.month)}</span>
        <span className="home-wall-share">
          {m.lead ? pct(m.share) : m.state === 'none' ? '–' : '?'}
        </span>
      </span>
    </>
  );
  return (
    <div
      className="home-wall-slot"
      data-lane={onLane ? '' : undefined}
      data-lane-start={onLane && laneStart ? '' : undefined}
      data-lane-end={onLane && laneEnd ? '' : undefined}
      style={
        {
          '--wall-column': m.column,
          '--wall-column-6': sixWide(m.column),
          '--wall-row-6': m.column > 6 ? 3 : 1,
        } as CSSProperties
      }
    >
      {m.data.events > 0 ? (
        <button
          type="button"
          className="home-wall-tile"
          data-month={m.month}
          data-state={m.state}
          aria-label={label}
          aria-pressed={pressed}
          tabIndex={tabbable ? 0 : -1}
          onFocus={() => onFocus(m.month)}
          onClick={() => onChoose(m.data)}
        >
          {body}
        </button>
      ) : (
        <span
          className="home-wall-tile"
          role="img"
          data-state={m.state}
          aria-label={label}
        >
          {body}
        </span>
      )}
    </div>
  );
});
