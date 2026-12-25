import {
  memo,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { Clock, ListMusic, Play } from 'lucide-react';
import { MILESTONE_RULES, type Milestone } from '../../shared/milestones';
import type { StoryMedia } from '../../shared/listening-stories';
import { number } from '../../api';
import { Frame } from '../home/Frame';
import { Badge, NameButton, type Open } from './Badge';
import {
  mediaKey,
  monthDay,
  pillText,
  spokenAmount,
  tierOf,
  yearBadges,
  yearSummary,
  balancedColumns,
  badgeTrack,
  BADGE_GAP,
} from './milestone-badges';
import { plaqueStory } from './unlock-story';

/** Columns and their width for a row of `count` badges, from the list's own width. */
function useBalancedColumns(count: number) {
  const ref = useRef<HTMLOListElement>(null);
  const [grid, setGrid] = useState<{ columns: number; track: number }>();
  useLayoutEffect(() => {
    const list = ref.current;
    // Without ResizeObserver the stylesheet's own fill applies.
    if (!list || typeof ResizeObserver === 'undefined') return;
    const fit = () => {
      const columns = balancedColumns(count, list.clientWidth);
      const track = badgeTrack(list.clientWidth);
      // Keep the same object when nothing changed, so React skips the render.
      setGrid((grid) =>
        grid?.columns === columns && grid.track === track
          ? grid
          : { columns, track },
      );
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(list);
    return () => observer.disconnect();
  }, [count]);
  return [ref, grid] as const;
}

const EMPTY_FRESH: ReadonlySet<string> = new Set();

/**
 * One year of reached milestones: its headline badge, which replays its
 * certification, then the rest. Milestones new on this visit wear a New pill.
 */
export const MilestoneYear = memo(function MilestoneYear({
  year,
  items,
  media,
  open,
  fresh = EMPTY_FRESH,
  onReplay,
}: {
  year: string;
  items: Milestone[];
  media: Record<string, StoryMedia>;
  open: Open;
  fresh?: ReadonlySet<string>;
  onReplay?: (item: Milestone, opener: HTMLElement) => void;
}) {
  const id = useId();
  const listId = useId();
  const [opened, setOpened] = useState(false);
  const { headline, badges, songs } = useMemo(
    () => yearBadges(items, media),
    [items, media],
  );
  const summary = useMemo(() => yearSummary(items), [items]);
  const first = number(MILESTONE_RULES.song[0]);
  const [badgeList, grid] = useBalancedColumns(
    badges.length + (songs.length > 0 ? 1 : 0),
  );
  return (
    <article className="ms-year" aria-labelledby={id} data-year={year}>
      <header className="ms-year-head">
        <h4 id={id} tabIndex={-1}>
          {year}
        </h4>
        <p>{summary}</p>
      </header>
      <div className="ms-year-body">
        <div className="ms-headline">
          <MilestoneBadge
            item={headline}
            size="large"
            media={media}
            open={open}
            isNew={fresh.has(headline.id)}
          />
          {onReplay && (
            <button
              type="button"
              className="ms-replay"
              onClick={(event) => onReplay(headline, event.currentTarget)}
            >
              <Play aria-hidden="true" />
              Replay{' '}
              <span className="sr-only">
                the moment: {plaqueStory(headline, items).plain}
              </span>
            </button>
          )}
        </div>
        {(badges.length > 0 || songs.length > 0) && (
          <ol
            ref={badgeList}
            className="ms-badges"
            aria-label={`More milestones in ${year}`}
            data-columns={grid?.columns}
            style={
              grid
                ? ({
                    '--ms-columns': grid.columns,
                    '--ms-track': `${grid.track}px`,
                    '--ms-gap': `${BADGE_GAP}px`,
                  } as CSSProperties)
                : undefined
            }
          >
            {badges.map((item) => (
              <li key={item.id}>
                <MilestoneBadge
                  item={item}
                  size="small"
                  media={media}
                  open={open}
                  isNew={fresh.has(item.id)}
                />
              </li>
            ))}
            {songs.length > 0 && (
              <li>
                <button
                  type="button"
                  className="ms-fold"
                  aria-expanded={opened}
                  aria-controls={opened ? listId : undefined}
                  aria-label={`${songs.length} songs that reached ${first} counted listens`}
                  onClick={() => setOpened(!opened)}
                >
                  <Badge
                    size="small"
                    tier="bronze"
                    picture={
                      <span className="ms-ring-icon">
                        <ListMusic />
                      </span>
                    }
                    pill={`${first} ×${songs.length}`}
                    name={`${songs.length} songs`}
                    line={`${first} counted listens each`}
                  />
                </button>
              </li>
            )}
          </ol>
        )}
      </div>
      {songs.length > 0 && opened && (
        <ol
          id={listId}
          className="ms-list ms-lines ms-song-list"
          aria-label={`Songs that reached ${first} counted listens in ${year}`}
        >
          {songs.map((item) =>
            item.track ? (
              <li key={item.id}>
                <Frame
                  media={media[mediaKey(item) ?? '']}
                  name={item.track.name}
                  identity={item.track.key}
                  width="28px"
                />
                <div>
                  <NameButton open={open} kind="track" entity={item.track} />
                  <small>{artistOf(item.track)}</small>
                </div>
                <time dateTime={item.day}>{monthDay(item.day)}</time>
              </li>
            ) : null,
          )}
        </ol>
      )}
    </article>
  );
});

const artistOf = (track: { artist: string }) =>
  track.artist || 'Unknown artist';

function MilestoneBadge({
  item,
  size,
  media,
  open,
  isNew = false,
}: {
  item: Milestone;
  size: 'large' | 'small';
  media: Record<string, StoryMedia>;
  open: Open;
  isNew?: boolean;
}) {
  const large = size === 'large';
  const date = monthDay(item.day);
  const count = number(item.threshold);
  const key = mediaKey(item);
  const frame = (entity: { key: string; name: string }) => (
    <Frame
      media={key ? media[key] : undefined}
      name={entity.name}
      identity={entity.key}
      width={large ? '112px' : '56px'}
    />
  );
  // A large badge's artwork turns as its record's label; the clock does not.
  const shared = {
    size,
    tier: tierOf(item),
    pill: pillText(item),
    spin: item.kind !== 'hours',
    isNew,
  };
  if (item.kind === 'artist' && item.artist)
    return (
      <Badge
        {...shared}
        spoken={large ? undefined : spokenAmount(item)}
        picture={frame(item.artist)}
        name={<NameButton open={open} kind="artist" entity={item.artist} />}
        line={large ? `${date} · ${count} counted listens` : date}
      />
    );
  if (item.kind === 'song' && item.track)
    return (
      <Badge
        {...shared}
        spoken={large ? undefined : spokenAmount(item)}
        picture={frame(item.track)}
        name={<NameButton open={open} kind="track" entity={item.track} />}
        line={
          large
            ? `${date} · ${count} counted listens · ${artistOf(item.track)}`
            : date
        }
      />
    );
  if (item.kind === 'listens' && item.track)
    return (
      <Badge
        {...shared}
        picture={frame(item.track)}
        name={`${count}th counted listen`}
        line={
          <>
            {`${date} · `}
            <NameButton open={open} kind="track" entity={item.track} />
            {large && ` · ${artistOf(item.track)}`}
          </>
        }
      />
    );
  if (item.kind !== 'hours') return null;
  // Measured hours: a clock stands in for a picture.
  return (
    <Badge
      {...shared}
      picture={
        <span className="ms-ring-icon">
          <Clock />
        </span>
      }
      name={spokenAmount(item)}
      line={date}
    />
  );
}
