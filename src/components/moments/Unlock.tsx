import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { Clock, Download, LoaderCircle, X } from 'lucide-react';
import type { Milestone } from '../../shared/milestones';
import type { StoryMedia } from '../../shared/listening-stories';
import { number } from '../../api';
import { Frame } from '../home/Frame';
import { tierOf } from '../motion/certification';
import { Medal } from '../motion/Medal';
import { useMotionPreference } from '../motion/motion-preference';
import { Plaque } from '../motion/Plaque';
import { Turntable } from '../motion/Turntable';
import { MOMENT_MS } from '../motion/useMoment';
import { Dialog, IconButton } from '../ui';
import { mediaKey } from './milestone-badges';
import { dayName } from './panel-query';
import { fullShow } from './unlock-seen';
import { plaqueStory, type Story } from './unlock-story';
import './unlock.css';

export type CloseHow = 'done' | 'show';

const TIER_NAMES = {
  gold: 'Gold',
  silver: 'Silver',
  bronze: 'Bronze',
  archive: 'Archive',
} as const;

/** Who or what reached a milestone, as the queue names it. */
const who = (item: Milestone) =>
  item.artist?.name ??
  (item.kind === 'listens'
    ? `the ${number(item.threshold)}th listen`
    : item.kind === 'hours'
      ? `${number(item.threshold)} measured hours`
      : (item.track?.name ?? 'A song'));
const reachedLine = (item: Milestone) =>
  item.kind === 'artist' || item.kind === 'song'
    ? `${who(item)} reached ${number(item.threshold)}`
    : item.kind === 'listens'
      ? `your ${number(item.threshold)}th counted listen`
      : who(item);

/**
 * A milestone certified like a gold record, one after another: the page's
 * celebration dialog, portalled out of the page so it is never inside the
 * page's moment. Gold, silver and archive marks play the whole moment (the
 * record drops onto the turntable, the medal flips in and notes burst), then
 * settle into the framed plaque; bronze marks and songs open on the plaque.
 * Reduced motion always opens on the plaque.
 *
 * `onShown` hears each milestone as its card first shows, and `onClose` how
 * the dialog closed and on which milestone.
 */
export default function Unlock({
  list,
  replay = false,
  reached,
  media,
  firstDay,
  onShown,
  onClose,
}: {
  list: Milestone[];
  /** Replaying a milestone from its year, rather than celebrating a new one. */
  replay?: boolean;
  reached: Milestone[];
  media: Record<string, StoryMedia>;
  firstDay: string | null;
  onShown: (id: string) => void;
  onClose: (how: CloseHow, item: Milestone) => void;
}) {
  const [at, setAt] = useState(0);
  const item = list[Math.min(at, list.length - 1)];
  const closedRef = useRef(false);
  const shown = useEffectEvent((id: string) => onShown(id));
  useEffect(() => shown(item.id), [item.id]);
  const close = (how: CloseHow) => {
    if (closedRef.current) return;
    closedRef.current = true;
    onClose(how, item);
  };
  const tier = tierOf(item);
  // Ids made here, not from milestone ids, which can hold spaces.
  const titleId = useId();
  const lineId = useId();
  return (
    <Dialog
      className="unlock"
      data-tier={tier}
      labelledBy={titleId}
      describedBy={lineId}
      hideClose
      onClose={() => close('done')}
    >
      <Stage
        key={item.id}
        item={item}
        story={plaqueStory(item, reached)}
        media={media}
        firstDay={firstDay}
        replay={replay}
        position={at}
        total={list.length}
        rest={list.slice(at + 1)}
        onNext={() => setAt((n) => n + 1)}
        close={close}
        titleId={titleId}
        lineId={lineId}
      />
    </Dialog>
  );
}

function Stage({
  item,
  story,
  media,
  firstDay,
  replay,
  position,
  total,
  rest,
  onNext,
  close,
  titleId,
  lineId,
}: {
  item: Milestone;
  story: Story;
  media: Record<string, StoryMedia>;
  firstDay: string | null;
  replay: boolean;
  position: number;
  total: number;
  rest: Milestone[];
  onNext: () => void;
  close: (how: CloseHow) => void;
  titleId: string;
  lineId: string;
}) {
  const { reducedMotion } = useMotionPreference();
  const full = fullShow(item);
  // The dialog's own moment: the whole show for MOMENT_MS, then the plaque.
  const [state, setState] = useState<'play' | 'still'>(
    full && !reducedMotion ? 'play' : 'still',
  );
  const done = useRef<HTMLButtonElement>(null);
  const skipButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (state !== 'play') return;
    const timer = setTimeout(() => {
      // Skip leaves with the stage: focus moves on to Done, never to the page.
      if (skipButton.current === document.activeElement) done.current?.focus();
      setState('still');
    }, MOMENT_MS);
    return () => clearTimeout(timer);
  }, [state]);
  const moment = reducedMotion ? 'still' : state;
  const [message, setMessage] = useState('');
  const [statusError, setStatusError] = useState(false);
  const [saving, setSaving] = useState(false);
  const tier = tierOf(item);
  const key = mediaKey(item);
  const entity = item.artist ?? item.track;
  const label =
    item.kind === 'hours' || !entity ? (
      <span className="unlock-clock">
        <Clock aria-hidden="true" />
      </span>
    ) : (
      <Frame
        media={key ? media[key] : undefined}
        name={entity.name}
        identity={entity.key}
        width="120px"
      />
    );

  const skip = () => {
    setState('still');
    done.current?.focus();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(story.plain);
      setStatusError(false);
      setMessage('Copied.');
    } catch {
      setStatusError(true);
      setMessage('Copying isn’t available here.');
    }
  };
  const save = async () => {
    if (saving) return;
    setSaving(true);
    setStatusError(false);
    setMessage('Preparing the image…');
    try {
      const { savePlaque } = await import('./plaque-card');
      const sleeve = await savePlaque({
        item,
        story,
        image: key ? (media[key]?.image ?? null) : null,
        firstDay,
      });
      setStatusError(false);
      setMessage(
        sleeve
          ? 'Image saved with a plain label: the artwork could not be downloaded.'
          : 'Image saved.',
      );
    } catch (reason) {
      setStatusError(true);
      setMessage(
        reason instanceof Error && reason.name === 'Error'
          ? reason.message
          : 'This browser could not save the image.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="unlock-stage"
      data-moment={moment}
      onClick={(event) => {
        if (
          event.target === event.currentTarget ||
          (event.target instanceof HTMLElement &&
            event.target.classList.contains('unlock-body'))
        ) {
          close('done');
        }
      }}
    >
      <div className="unlock-glow" aria-hidden="true" />
      <div className="unlock-top">
        <p className="unlock-count">
          {replay ? 'Certified' : 'New milestone'}
          {total > 1 && (
            <span>
              {' '}
              {position + 1} of {total}
            </span>
          )}
        </p>
        {moment === 'play' && (
          <button
            ref={skipButton}
            type="button"
            className="unlock-text-button"
            onClick={skip}
            autoFocus
          >
            Skip to the card
          </button>
        )}
        <IconButton
          label="Close"
          variant="quiet"
          className="unlock-icon-button"
          onClick={() => close('done')}
        >
          <X size={20} aria-hidden="true" />
        </IconButton>
      </div>
      <div className="unlock-body">
        <Plaque
          className="unlock-plaque"
          tier={tier}
          headingId={titleId}
          spoken={story.spoken}
          figure={story.figure}
          suffix={story.suffix}
          unit={story.unit}
          name={story.name}
          by={story.by}
          foot={firstDay ? `Recorded since ${dayName(firstDay)}` : undefined}
          art={
            <span className="unlock-deck">
              <Turntable label={label} tier={tier} playing />
              <span className="unlock-medal">
                <Medal
                  tier={tier}
                  text={story.pill}
                  label={TIER_NAMES[tier]}
                  burst={full}
                  enter={!full && !reducedMotion}
                  size="100%"
                />
              </span>
            </span>
          }
        >
          <p id={lineId}>{story.line}</p>
          {story.more && <p className="unlock-more">{story.more}</p>}
        </Plaque>
        <div className="unlock-actions">
          <button
            type="button"
            className="unlock-button"
            onClick={save}
            disabled={saving}
            aria-busy={saving || undefined}
          >
            {saving ? (
              <LoaderCircle aria-hidden="true" className="unlock-saving" />
            ) : (
              <Download aria-hidden="true" />
            )}
            {saving ? 'Saving…' : 'Save image'}
          </button>
          <button type="button" className="unlock-button" onClick={copy}>
            Copy text
          </button>
          {!replay && (
            <button
              type="button"
              className="unlock-button unlock-push"
              onClick={() => close('show')}
            >
              See it in Milestones
            </button>
          )}
          <button
            ref={done}
            type="button"
            className={
              replay
                ? 'unlock-button unlock-primary unlock-push'
                : 'unlock-button unlock-primary'
            }
            onClick={() => close('done')}
            autoFocus={moment !== 'play'}
          >
            Done
          </button>
        </div>
        {rest.length > 0 && (
          <div className="unlock-queue">
            <span>
              {rest.length} more since your last visit:{' '}
              {rest.map(reachedLine).join(', ')}.
            </span>
            <button type="button" className="unlock-button" onClick={onNext}>
              Next: {who(rest[0])}
            </button>
          </div>
        )}
        <p
          className={statusError ? 'unlock-status is-error' : 'unlock-status'}
          role="status"
        >
          {message}
        </p>
      </div>
    </div>
  );
}
