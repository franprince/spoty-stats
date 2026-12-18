import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import type { WeeklyFavorite } from '../shared/types';
import { useEntityDetails } from './entity-details-context';
import type { EntityDetailTarget } from './EntityDetailsDialog';
import { Flaps } from './motion/Flaps';
import { MomentReplay } from './motion/MomentReplay';
import { identityColor } from './motion/identityColor';
import { useMoment } from './motion/useMoment';
import { consecutive } from './weekly-runs';
import {
  WEEK_MS,
  weekDate,
  artistName,
  weeksWord,
  dateList,
  flapWords,
  weekFact,
  runBands,
  artistTallies,
  topSong,
} from './weekly-board';
import { favoriteAccents, favoriteWeekLabel } from './weekly-favorites';
import { FavoriteCard } from './FavoriteCard';
export function WeeklyFavorites({
  weeks,
  timezone,
  focusHeading = false,
  onOpenEntity,
}: {
  weeks: WeeklyFavorite[];
  timezone: string;
  /** Focus the heading on arrival, as when opened from Top lists. */
  focusHeading?: boolean;
  onOpenEntity?: (target: EntityDetailTarget) => void;
}) {
  if (!weeks.length) return null;
  return (
    <WeeksAtNumberOne
      weeks={weeks}
      timezone={timezone}
      focusHeading={focusHeading}
      onOpenEntity={onOpenEntity}
    />
  );
}

function WeeksAtNumberOne({
  weeks,
  timezone,
  focusHeading,
  onOpenEntity,
}: {
  weeks: WeeklyFavorite[];
  timezone: string;
  focusHeading: boolean;
  onOpenEntity?: (target: EntityDetailTarget) => void;
}) {
  const details = useEntityDetails();
  const openEntity = onOpenEntity ?? details?.openEntityDetails;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusHeading) heading.current?.focus();
  }, [focusHeading]);
  const id = useId();
  const flap = useRef<HTMLDivElement>(null);
  // The page's one moment is the board alone: the poster card sits beside it.
  const moment = useMoment('favorites-weekly', flap);
  const [picked, setPicked] = useState(0);
  // Once a week is picked, the board flips each new title in (Flaps enter);
  // the moment plays only on the first arrival.
  const [stepped, setStepped] = useState(false);
  const total = weeks.length;
  // `weeks` is newest first, so index 0 is the latest week.
  const index = Math.min(picked, total - 1);
  const week = weeks[index];
  const label = favoriteWeekLabel(week.week);
  const artist = artistName(week);
  const fact = weekFact(weeks, index);
  const behind = Math.round(
    (Date.parse(`${weeks[0].week}T12:00:00Z`) -
      Date.parse(`${week.week}T12:00:00Z`)) /
      WEEK_MS,
  );
  const oldest = [...weeks].reverse();
  const bands = runBands(oldest);
  const tallies = artistTallies(weeks);
  const song = topSong(weeks);
  const pick = (next: number) => {
    if (next === index || next < 0 || next >= total) return;
    setPicked(next);
    setStepped(true);
  };
  return (
    <section className="weeks" aria-labelledby={`${id}-heading`}>
      <div className="weeks-head">
        <h2
          className="sr-only"
          ref={heading}
          id={`${id}-heading`}
          tabIndex={-1}
        >
          Weeks at number one
        </h2>
        <p>
          {total === 1
            ? 'Your most-played song in each Monday to Sunday week, for the latest week in this selection.'
            : `Your most-played song in each Monday to Sunday week, for the latest ${total} weeks in this selection.`}
        </p>
      </div>
      <div className="weeks-stage">
        <div ref={flap} className="weeks-flap" data-moment={moment.state}>
          <div className="weeks-flap-meta">
            <span>
              Week of <b>{label}</b>
            </span>
            <span>
              {index === 0
                ? 'Latest week'
                : `${behind} ${weeksWord(behind)} before the latest`}
            </span>
          </div>
          <div className="weeks-board" aria-hidden="true">
            {flapWords(week.title).map((word, i) => (
              <Flaps key={`${week.week}:${i}`} text={word} enter={stepped} />
            ))}
          </div>
          <p className="weeks-flap-artist" aria-hidden="true">
            {artist}
          </p>
          <p className="weeks-flap-fact" aria-hidden="true">
            {fact}
          </p>
          <p className="sr-only" aria-live="polite">
            {`Week of ${label}: ${week.title} by ${artist}. ${fact}`}
          </p>
          <div className="weeks-flap-controls">
            <button
              type="button"
              onClick={() => pick(index + 1)}
              disabled={index === total - 1}
            >
              Earlier week
            </button>
            <button
              type="button"
              onClick={() => pick(index - 1)}
              disabled={index === 0}
            >
              Later week
            </button>
            {openEntity && (
              <button
                type="button"
                onClick={() =>
                  openEntity({
                    kind: 'track',
                    item: {
                      key: week.key,
                      name: week.title,
                      artist,
                      album_artwork: week.image
                        ? { image: week.image, source_track_id: '' }
                        : null,
                    },
                  })
                }
              >
                Song details
              </button>
            )}
            <MomentReplay moment={moment} className="weeks-flap-replay" />
          </div>
        </div>
        <div className="weeks-card">
          <FavoriteCard
            key={week.week}
            week={week}
            timezone={timezone}
            accent={favoriteAccents[index % favoriteAccents.length]}
          />
        </div>
      </div>
      <div className="weeks-run">
        <h3 id={`${id}-run`}>The run</h3>
        <div
          className="weeks-run-bands"
          role="group"
          aria-labelledby={`${id}-run`}
        >
          {bands.map((band) => (
            <div key={band.offset} className="weeks-run-band">
              <div
                className="weeks-run-grid"
                data-runs={band.brackets.length ? 'yes' : undefined}
              >
                {band.brackets.map((bracket) => {
                  const continues =
                    bracket.continuesFromPrevious && bracket.continuesToNext
                      ? 'both'
                      : bracket.continuesFromPrevious
                        ? 'start'
                        : bracket.continuesToNext
                          ? 'end'
                          : undefined;
                  return (
                    <div
                      key={`${band.offset}-${bracket.from}`}
                      className="weeks-bracket"
                      aria-hidden={bracket.primary ? undefined : true}
                      data-continues={continues}
                      style={
                        {
                          '--c': identityColor(bracket.key),
                          '--span': `${bracket.from + 1} / ${bracket.to + 2}`,
                        } as CSSProperties
                      }
                    >
                      {/* Clipped to its weeks' columns, so the full text is a tooltip. */}
                      {bracket.primary && (
                        <span title={bracket.text}>{bracket.text}</span>
                      )}
                    </div>
                  );
                })}
                {band.weeks.map((tile, col) => {
                  const position = band.offset + col;
                  const at = total - 1 - position;
                  return (
                    <button
                      key={tile.week}
                      type="button"
                      className="weeks-tile"
                      aria-pressed={at === index}
                      style={
                        {
                          '--c': identityColor(tile.artist_key),
                          '--col': col + 1,
                        } as CSSProperties
                      }
                      onClick={() => pick(at)}
                    >
                      <span className="weeks-tile-date">
                        {weekDate(tile.week)}
                      </span>{' '}
                      <span className="weeks-tile-title">{tile.title}</span>{' '}
                      <span className="weeks-tile-artist">
                        {artistName(tile)}
                      </span>
                      {at === 0 && (
                        <>
                          {' '}
                          <span className="weeks-tile-now">Latest</span>
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="weeks-tallies">
        <div>
          <h3 id={`${id}-tallies`}>Weeks at the top, by artist</h3>
          <ul className="weeks-tally-list" aria-labelledby={`${id}-tallies`}>
            {tallies.map((tally) => (
              <li
                key={tally.key}
                className="weeks-tally"
                style={
                  {
                    '--c': identityColor(tally.key),
                    '--w': `${(tally.count / total) * 100}%`,
                  } as CSSProperties
                }
              >
                {openEntity ? (
                  <button
                    type="button"
                    className="ui-button is-text weeks-tally-name"
                    onClick={() =>
                      openEntity({
                        kind: 'artist',
                        item: {
                          key: tally.key,
                          name: tally.name,
                        },
                      })
                    }
                  >
                    {tally.name}
                  </button>
                ) : (
                  <span className="weeks-tally-name">{tally.name}</span>
                )}
                <span className="weeks-tally-count">
                  <b>{tally.count}</b> of {total} {weeksWord(total)}
                </span>
                <span className="weeks-tally-bar" aria-hidden="true">
                  <i />
                </span>
              </li>
            ))}
          </ul>
        </div>
        {total > 1 && (
          <div className="weeks-song">
            {song ? (
              <>
                <p className="weeks-song-small">
                  Most weeks at the top for one song
                </p>
                <p className="weeks-song-big">
                  {openEntity ? (
                    <button
                      type="button"
                      className="ui-button is-text weeks-song-trigger"
                      onClick={() =>
                        openEntity({
                          kind: 'track',
                          item: {
                            key: song[0].key,
                            name: song[0].title,
                            artist: artistName(song[0]),
                            album_artwork: song[0].image
                              ? { image: song[0].image, source_track_id: '' }
                              : null,
                          },
                        })
                      }
                    >
                      {`${song[0].title}, ${song.length} weeks`}
                    </button>
                  ) : (
                    `${song[0].title}, ${song.length} weeks`
                  )}
                </p>
                <p className="weeks-song-small">
                  {`${artistName(song[0])}, weeks of ${dateList.format(song.map((w) => weekDate(w.week)))}${song.some((w, i) => i > 0 && consecutive(song[i - 1].week, w.week)) ? '' : ', never two in a row'}.`}
                </p>
              </>
            ) : (
              <p className="weeks-song-small">
                {`No song held the top spot twice in these ${total} weeks.`}
              </p>
            )}
          </div>
        )}
      </div>
      <p className="weeks-note">
        {`Ranked by recorded events in each Monday to Sunday week in ${timezone} time, using your current filters. Weeks without records are left out. On the card, dashed days fall outside the selected period and zero means no recorded events. Your archive may have gaps.`}
      </p>
    </section>
  );
}
