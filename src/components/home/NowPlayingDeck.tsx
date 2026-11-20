import { useState, type ReactNode, type Ref } from 'react';
import { ArrowLeft, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import type { StoryMedia } from '../../shared/listening-stories';
import { number } from '../../api';
import { Equalizer } from '../motion/Equalizer';
import { MomentReplay } from '../motion/MomentReplay';
import { useMotionPreference } from '../motion/motion-preference';
import { Odometer } from '../motion/Odometer';
import type { Moment } from '../motion/useMoment';
import { spotifySrcSet } from '../spotify-image';
import { deckSentence, nameFit, wholeHours } from './deck-copy';
import { detailOf, type Detail } from './entity-detail';
import { EntityDialog } from './EntityDialog';
import { Frame } from './Frame';
import { monthName, shareText } from './format';
import type { LeaderCounts } from './LeaderDetail';
import './deck.css';

/**
 * The page's main image is the leader's square: the full width of a phone,
 * 420px beside the words on a wider screen.
 */
const artSizes = '(max-width: 860px) 100vw, 420px';

/**
 * Home's Now playing deck, after proposal 01: one tile lit in the leader's
 * colour, with the leader's picture beside its name, the sentence and the
 * figures, a transport row, and the timeline (`children`) drawn across the
 * bottom. It shows the whole selection or the month on the deck, and stays
 * mounted as months change, so only its contents move.
 */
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
  const [detail, setDetail] = useState<Detail | null>(null);
  const lead = counts.leaders[0];
  // A new leader drops its picture in; the first one, on page open, does not.
  // While motion is paused a new picture simply appears: a drop held at its
  // first frame would hide it.
  const leadKey = lead?.key ?? null;
  const [art, setArt] = useState({ key: leadKey, drop: false });
  if (art.key !== leadKey) setArt({ key: leadKey, drop: !paused });
  const glow = lead ? media['artist:' + lead.key]?.image : undefined;
  const fit = lead ? nameFit(lead.name) : null;
  const sentence = deckSentence(counts, month);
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
      <div className="home-deck-amb" aria-hidden="true">
        {glow && <DeckGlow key={glow} src={glow} />}
      </div>
      <div className="home-deck-top">
        <div className={`home-deck-art${art.drop ? ' is-swapped' : ''}`}>
          {lead ? (
            <Frame
              key={lead.key}
              media={media['artist:' + lead.key]}
              name={lead.name}
              identity={lead.key}
              eager={{ sizes: artSizes }}
            />
          ) : (
            <span className="frame home-deck-blank" />
          )}
        </div>
        <div className="home-deck-meta">
          <h2 className="home-kicker" ref={headingRef} tabIndex={-1}>
            <Equalizer share={1} bars={4} />{' '}
            <strong>{month ? 'On the deck' : 'Now playing'}</strong> ·{' '}
            <span id={nameId}>{month ? monthName(month) : label}</span>
          </h2>
          {lead ? (
            <p
              className="home-deck-name"
              data-cjk={fit?.cjk ? '' : undefined}
              data-long={fit?.long ? '' : undefined}
            >
              <button
                type="button"
                className="name-button"
                onClick={() => setDetail(detailOf('artist', lead))}
              >
                {lead.name}
              </button>
            </p>
          ) : (
            <p className="home-deck-name home-deck-unknown">
              No artist names recorded in this {month ? 'month' : 'selection'}.
            </p>
          )}
          {sentence && (
            <p className="home-deck-sub">
              {sentence.map((part, i) =>
                typeof part === 'string' ? part : <b key={i}>{part.strong}</b>,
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
                      : `of your ${number(counts.events)} counted listens`}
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
                      {unknownTime ? 'unknown' : wholeHours(counts.measured_ms)}
                    </dd>
                  </div>
                  {run && (
                    <div>
                      <dt>
                        {run.months === 1 && !run.atLeast
                          ? 'month at the top'
                          : 'months running at the top'}
                        {run.atLeast ? ', counted within this selection' : ''}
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
                        {unknownTime ? 'unknown' : wholeHours(lead.measured_ms)}
                      </dd>
                    </div>
                  </>
                )
              )}
            </dl>
          )}
          <div className="home-transport">
            <button
              type="button"
              className="home-step home-step-earlier"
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
              className="home-step home-step-later"
              aria-label="Later month"
              aria-disabled={!later}
              onClick={() => step(later)}
            >
              <SkipForward aria-hidden="true" fill="currentColor" />
            </button>
            {month && (
              <button
                type="button"
                className="home-deck-pill home-deck-back"
                onClick={onBack}
              >
                <ArrowLeft aria-hidden="true" />
                Back to {label}
              </button>
            )}
            {!reducedMotion && (
              <button
                type="button"
                className="home-deck-pill home-deck-pause"
                onClick={onPause}
              >
                {paused ? (
                  <Play aria-hidden="true" fill="currentColor" />
                ) : (
                  <Pause aria-hidden="true" fill="currentColor" />
                )}
                {paused ? 'Play motion' : 'Pause motion'}
              </button>
            )}
          </div>
          <p className="sr-only" role="status">
            {stepped ? `On the deck: ${monthName(stepped)}` : ''}
          </p>
        </div>
      </div>
      {children}
      <EntityDialog
        detail={detail}
        query={query}
        timezone={timezone}
        onClose={() => setDetail(null)}
      />
    </div>
  );
}

/** The leader's picture again, blurred into the tile's light; gone if it fails. */
function DeckGlow({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      sizes="auto, 640px"
      srcSet={spotifySrcSet(src)}
      onError={() => setFailed(true)}
    />
  );
}
