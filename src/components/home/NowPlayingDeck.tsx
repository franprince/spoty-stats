import {
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import {
  ArrowUpRight,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import type { StoryMedia } from '../../shared/listening-stories';
import { Equalizer } from '../motion/Equalizer';
import { MomentReplay } from '../motion/MomentReplay';
import { useMotionPreference } from '../motion/motion-preference';
import { Odometer } from '../motion/Odometer';
import type { Moment } from '../motion/useMoment';
import { ArtistArt } from '../artwork/ArtistArt';
import { useArtistFrame } from '../artwork/frames';
import { useReadOnly } from '../../read-only';
import { lazyWithRetry } from '../../lib/lazy-recovery';
import { ErrorBoundary } from '../ui';
import { FrameToggle } from '../artwork/FrameToggle';
import sky from '../../assets/orbit-sky.webp';
import mobileSky from '../../assets/orbit-sky-small.webp';
import { deckSentence, nameFit, wholeHours } from './deck-copy';
import {
  EntityDetailsDialog,
  type EntityDetailTarget,
} from '../EntityDetailsDialog';

import { number, monthName, shareText } from './format';
import type { LeaderCounts } from './LeaderDetail';
import './deck.css';

const FrameEditor = lazyWithRetry(
  () =>
    import('../artwork/FrameEditor').then((module) => ({
      default: module.FrameEditor,
    })),
  { key: 'frame-editor' },
);

/** The hero and timeline stay mounted when the listener selects a month. */
export function NowPlayingDeck({
  counts,
  month,
  label,
  nameId,
  headingRef,
  media,
  query,
  timezone,
  note,
  run,
  earlier,
  later,
  onStep,
  onBack,
  periodBack,
  moment,
  paused,
  onPause,
  since,
  children,
}: {
  /** The summary, or the month on the deck. */
  counts: LeaderCounts;
  /** 'YYYY-MM' on a month; null on the summary. */
  month: string | null;
  /** The selection's label: "All history". */
  label: string;
  /** The id of the span that names Home's region. */
  nameId: string;
  headingRef: Ref<HTMLHeadingElement>;
  media: Record<string, StoryMedia>;
  /** The leader's details open with this (the month's, on a month). */
  query: string;
  timezone: string;
  /** A month's note. */
  note: string | null;
  /** A month's run at the top. */
  run: { months: number; atLeast: boolean } | null;
  /** The listened month before; on the summary, the latest month. */
  earlier: string | null;
  /** The listened month after; null on the summary. */
  later: string | null;
  onStep: (month: string) => void;
  onBack: () => void;
  /** The way back from a period picked on the timeline, on the summary. */
  periodBack?: { label: string; onBack: () => void };
  /** The page's moment; its replay also ends a pause. */
  moment: Moment;
  /** The viewer paused the page's loops (Home holds the pause). */
  paused: boolean;
  /** Pause motion, or play it again. */
  onPause: () => void;
  /** The first year: "Replay since 2015". */
  since: string;
  /** The scrubber, drawn inside the tile. */
  children: ReactNode;
}) {
  const { reducedMotion } = useMotionPreference();
  const readOnly = !!useReadOnly();
  const [detail, setDetail] = useState<EntityDetailTarget | null>(null);
  const [selection, setSelection] = useState({ query, index: 0 });
  const index =
    !month && selection.query === query && counts.leaders[selection.index]
      ? selection.index
      : 0;
  if (index !== selection.index) setSelection({ query, index });
  const lead = counts.leaders[index];
  const cycle = (direction: number) =>
    setSelection({
      query,
      index:
        (index + direction + counts.leaders.length) % counts.leaders.length,
    });
  // A new leader drops its picture in; the first one, on page open, does not.
  // While motion is paused a new picture simply appears: a drop held at its
  // first frame would hide it.
  const leadKey = lead?.key ?? null;
  const [art, setArt] = useState({ key: leadKey, drop: false });
  if (art.key !== leadKey) setArt({ key: leadKey, drop: !paused });
  const framing = useArtistFrame(lead?.key ?? '');
  const isFraming = Boolean(lead && !readOnly && framing.editing);
  const frameTriggerRef = useRef<HTMLButtonElement>(null);
  const framingKey = useRef<string | null>(null);
  useEffect(() => {
    if (
      framingKey.current &&
      framingKey.current === leadKey &&
      !framing.editing
    ) {
      frameTriggerRef.current?.focus({ preventScroll: true });
    }
    framingKey.current = framing.editing ? leadKey : null;
  }, [framing.editing, leadKey]);
  const fit = lead ? nameFit(lead.name) : null;
  const sentence =
    index === 0
      ? deckSentence(counts, month, { readOnly })
      : [
          'Ranked ',
          {
            strong:
              '#' +
              (1 +
                counts.leaders.filter((row) => row.events > lead.events)
                  .length),
          },
          ' by counted listens in this selection.',
        ];
  const unknownTime = counts.measured_events === 0;
  // A step changes the deck away from the focus, so it is announced; a bar
  // chosen on the waveform says so itself.
  const [stepped, setStepped] = useState<string | null>(null);
  // Any other way off the stepped month ends its announcement.
  if (stepped !== null && stepped !== month) setStepped(null);
  const step = (target: string | null) => {
    if (!target) return;
    setStepped(target);
    onStep(target);
  };
  return (
    <div className="home-deck" data-view={month ? 'month' : 'summary'}>
      <div className="home-deck-top" data-framing={isFraming ? '' : undefined}>
        <picture className="home-deck-amb" aria-hidden="true">
          <source media="(max-width: 750px)" srcSet={mobileSky} />
          <img src={sky} alt="" />
        </picture>
        <div className={`home-deck-art${art.drop ? ' is-swapped' : ''}`}>
          {lead ? (
            <ArtistArt
              control={framing}
              artistKey={lead.key}
              name={lead.name}
              media={media['artist:' + lead.key]}
            />
          ) : (
            <span className="frame home-deck-blank" />
          )}
        </div>
        <div className="home-deck-meta">
          {isFraming && lead ? (
            <>
              <h2
                className="home-kicker sr-only"
                ref={headingRef}
                tabIndex={-1}
              >
                {month ? 'On the deck' : 'Now playing'} ·{' '}
                <span id={nameId}>{month ? monthName(month) : label}</span>
              </h2>
              <ErrorBoundary
                tier="widget"
                name="Artwork frame"
                resetKey={lead.key}
                onDismiss={framing.cancel}
              >
                <Suspense fallback={null}>
                  <FrameEditor
                    key={lead.key}
                    name={lead.name}
                    control={framing}
                  />
                </Suspense>
              </ErrorBoundary>
            </>
          ) : (
            <>
              <h2 className="home-kicker" ref={headingRef} tabIndex={-1}>
                <Equalizer share={1} bars={4} />{' '}
                <strong>{month ? 'On the deck' : 'Now playing'}</strong> ·{' '}
                <span id={nameId}>{month ? monthName(month) : label}</span>
              </h2>
              {lead ? (
                <p
                  aria-live="polite"
                  className="home-deck-name"
                  data-cjk={fit?.cjk ? '' : undefined}
                  data-long={fit?.long ? '' : undefined}
                >
                  {readOnly ? (
                    <span className="ui-button is-text name-text">
                      {lead.name}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="ui-button is-text"
                      onClick={() =>
                        setDetail({
                          kind: 'artist',
                          item: { key: lead.key, name: lead.name },
                        })
                      }
                    >
                      {lead.name}
                    </button>
                  )}
                </p>
              ) : (
                <p className="home-deck-name home-deck-unknown">
                  No artist names recorded in this{' '}
                  {month ? 'month' : 'selection'}.
                </p>
              )}
              {sentence && (
                <p className="home-deck-sub">
                  {sentence.map((part, i) =>
                    typeof part === 'string' ? (
                      part
                    ) : (
                      <b key={i}>{part.strong}</b>
                    ),
                  )}
                </p>
              )}
              {note && <p className="home-note">{note}</p>}
              {(lead || month) && (
                <dl className="home-deck-figs">
                  {lead && (
                    <div className="home-deck-share">
                      <dt>
                        {month
                          ? 'of the month’s counted listens'
                          : `of ${readOnly ? '' : 'your '}${number(counts.events)} counted ${counts.events === 1 ? 'listen' : 'listens'}`}
                      </dt>
                      <dd>
                        <Odometer value={shareText(lead.share)} />
                      </dd>
                    </div>
                  )}
                  {month ? (
                    <>
                      <div>
                        <dt>counted listens that month</dt>
                        <dd>{number(counts.events)}</dd>
                      </div>
                      <div>
                        <dt>measured hours that month</dt>
                        <dd>
                          {unknownTime
                            ? 'unknown'
                            : wholeHours(counts.measured_ms)}
                        </dd>
                      </div>
                      {run && (
                        <div>
                          <dt>
                            {run.months === 1 && !run.atLeast
                              ? 'month at the top'
                              : 'months running at the top'}
                            {run.atLeast
                              ? ', counted within this selection'
                              : ''}
                          </dt>
                          <dd>
                            {number(run.months)}
                            {run.atLeast ? '+' : ''}
                          </dd>
                        </div>
                      )}
                    </>
                  ) : (
                    lead && (
                      <>
                        <div>
                          <dt>counted listens</dt>
                          <dd>{number(lead.events)}</dd>
                        </div>
                        <div>
                          <dt>measured hours</dt>
                          <dd>
                            {unknownTime
                              ? 'unknown'
                              : wholeHours(lead.measured_ms)}
                          </dd>
                        </div>
                      </>
                    )
                  )}
                </dl>
              )}
              <div className="home-transport">
                {lead && !readOnly && (
                  <>
                    <button
                      type="button"
                      className="home-view-artist"
                      onClick={() =>
                        setDetail({
                          kind: 'artist',
                          item: { key: lead.key, name: lead.name },
                        })
                      }
                    >
                      View artist <ArrowUpRight size={17} aria-hidden />
                    </button>
                    <FrameToggle
                      control={framing}
                      buttonRef={frameTriggerRef}
                    />
                  </>
                )}
                {month && (
                  <button
                    type="button"
                    className="home-deck-pill"
                    onClick={onBack}
                  >
                    <ArrowLeft aria-hidden="true" />
                    Back to {label}
                  </button>
                )}
                {!month && periodBack && !readOnly && (
                  <button
                    type="button"
                    className="home-deck-pill"
                    onClick={periodBack.onBack}
                  >
                    <ArrowLeft aria-hidden="true" />
                    Back to {periodBack.label}
                  </button>
                )}
                {!month && counts.leaders.length > 1 && !framing.editing && (
                  <div className="home-cycle">
                    <button
                      type="button"
                      aria-label="Previous artist"
                      onClick={() => cycle(-1)}
                    >
                      <ChevronLeft size={18} aria-hidden />
                    </button>
                    <span>
                      {index + 1} / {counts.leaders.length}
                    </span>
                    <button
                      type="button"
                      aria-label="Next artist"
                      onClick={() => cycle(1)}
                    >
                      <ChevronRight size={18} aria-hidden />
                    </button>
                  </div>
                )}{' '}
              </div>
            </>
          )}
          <p className="sr-only" role="status">
            {stepped ? `On the deck: ${monthName(stepped)}` : ''}
          </p>
        </div>
      </div>
      <div className="home-section-head home-timeline-head">
        <h3>Listening timeline</h3>
        <div className="home-transport home-timeline-controls">
          {' '}
          <button
            type="button"
            className="home-step"
            aria-label={month ? 'Earlier month' : 'Latest month'}
            aria-disabled={!earlier}
            onClick={() => step(earlier)}
          >
            <SkipBack aria-hidden="true" fill="currentColor" />
          </button>
          <MomentReplay
            moment={moment}
            label={`Replay since ${since}`}
            className="home-deck-play"
          />
          <button
            type="button"
            className="home-step"
            aria-label="Later month"
            aria-disabled={!later}
            onClick={() => step(later)}
          >
            <SkipForward aria-hidden="true" fill="currentColor" />
          </button>
          {!reducedMotion && (
            <button type="button" className="home-deck-pill" onClick={onPause}>
              {paused ? (
                <Play aria-hidden="true" fill="currentColor" />
              ) : (
                <Pause aria-hidden="true" fill="currentColor" />
              )}
              {paused ? 'Play motion' : 'Pause motion'}
            </button>
          )}
        </div>
      </div>
      {children}
      {!readOnly && detail && (
        <EntityDetailsDialog
          detail={detail}
          query={query}
          timezone={timezone}
          onClose={() => setDetail(null)}
        />
      )}
    </div>
  );
}
