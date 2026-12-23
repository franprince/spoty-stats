import { useRef, useState } from 'react';
import { RankingCard, TrioCard, type Collection } from './RepeatCards';
import type { OnRepeatRanking, OnRepeatResponse } from '../shared/types';
import { number } from '../api';
import { Button } from './ui';
import { useEntityDetails } from './entity-details-context';
import type { EntityDetailTarget } from './EntityDetailsDialog';
import { cover, listens } from './favorites/countdown-copy';
import { Frame } from './home/Frame';
import { identityColor } from './motion/identityColor';
import { MomentReplay } from './motion/MomentReplay';
import { TapeDeck } from './motion/TapeDeck';
import { TapeSpine } from './motion/TapeSpine';
import { useMoment } from './motion/useMoment';
import './on-repeat.css';

/** Songs on the rack: the selection's most-played. */
const RACK = 10;

/**
 * One reel turn, in ms: the most-played song turns fastest (800ms), and a
 * song turns more slowly the fewer times it was played (up to 3.6s).
 */
const reelTurn = (count: number, top: number) =>
  Math.round(3600 - (2800 * count) / Math.max(1, top));

export type OnRepeatData = Pick<
  OnRepeatResponse,
  'filters' | 'period' | 'tracks' | 'artists' | 'albums'
>;

export function OnRepeat({
  report,
  onOpenEntity,
}: {
  report: OnRepeatData;
  onOpenEntity?: (target: EntityDetailTarget) => void;
}) {
  const [layout, setLayout] = useState<'cards' | 'trio'>('cards');
  const collections: Collection[] = [
    {
      label: 'Artists',
      singular: 'artist',
      items: report.artists,
      palette: 'Lime',
    },
    {
      label: report.filters.content === 'music' ? 'Songs' : 'Tracks',
      singular: report.filters.content === 'music' ? 'song' : 'track',
      items: report.tracks,
      palette: 'Lavender',
    },
    {
      label: 'Albums',
      singular: 'album',
      items: report.albums,
      palette: 'Peach',
    },
  ];
  // Report periods are local calendar dates. Never convert them through the
  // browser timezone or label all-history totals as a single week.
  const period =
    report.period.from && report.period.to
      ? `${report.period.from} — ${report.period.to}`
      : report.period.from
        ? `Since ${report.period.from}`
        : report.period.to
          ? `Through ${report.period.to}`
          : 'All recorded history';
  return (
    <div className="on-repeat-page">
      <RepeatTapes
        report={report}
        period={period}
        onOpenEntity={onOpenEntity}
      />
      <section aria-labelledby="repeat-cards-heading">
        <div className="ui-panel-heading is-section">
          <div>
            <span className="ui-kicker is-row">MADE TO SHARE</span>
            <h2 id="repeat-cards-heading">Cards to share</h2>
            <p>
              Your top artists, {collections[1].label.toLowerCase()} and albums
              as cards to save.
            </p>
          </div>
          <div
            className="ui-chips is-segmented"
            role="group"
            aria-label="Recap layout"
          >
            <button
              type="button"
              aria-pressed={layout === 'cards'}
              className="ui-chip"
              onClick={() => setLayout('cards')}
            >
              Separate cards
            </button>
            <button
              type="button"
              aria-pressed={layout === 'trio'}
              className="ui-chip"
              onClick={() => setLayout('trio')}
            >
              Trio
            </button>
          </div>
        </div>
        {layout === 'cards' ? (
          <div className="repeat-card-grid">
            {collections.map((collection) => (
              <RankingCard
                key={collection.label}
                collection={collection}
                period={period}
              />
            ))}
          </div>
        ) : (
          <TrioCard collections={collections} period={period} />
        )}
        <p className="repeat-note">
          Ranked by recorded events, then measured listening time, using your
          current filters. Album rankings cover only events that identify an
          album. Your archive may have gaps.
        </p>
      </section>
    </div>
  );
}

function RepeatTapes({
  report,
  period,
  onOpenEntity,
}: {
  report: OnRepeatData;
  period: string;
  onOpenEntity?: (target: EntityDetailTarget) => void;
}) {
  const details = useEntityDetails();
  const openEntity = onOpenEntity ?? details?.openEntityDetails;
  const songs = report.tracks.slice(0, RACK);
  const [picked, setPicked] = useState(0);
  const root = useRef<HTMLElement>(null);
  // The page's one moment: the tapes slide into the rack.
  const moment = useMoment('favorites-on-repeat', root, {
    ready: songs.length > 0,
  });
  const noun = report.filters.content === 'music' ? 'Songs' : 'Tracks';
  const keys = new Map(report.artists.map((a) => [a.name, a.key]));
  const artistIdentity = (item: OnRepeatRanking) =>
    item.artist_key ?? keys.get(item.artist) ?? item.artist;
  const color = (item: OnRepeatRanking) => identityColor(artistIdentity(item));
  const top = songs[0]?.count ?? 1;
  const at = Math.min(picked, songs.length - 1);
  const song = songs[at];
  const rank = song
    ? 1 + songs.filter((other) => other.count > song.count).length
    : 0;
  return (
    <section
      ref={root}
      className="repeat-tapes"
      data-moment={moment.state}
      aria-labelledby="repeat-heading"
    >
      <div className="ui-panel-heading is-section">
        <div>
          <h2 className="sr-only" id="repeat-heading">
            On repeat.
          </h2>
          <p>
            {period} · {report.filters.timezone}
          </p>
        </div>
        <MomentReplay moment={moment} label="Replay the tapes" />
      </div>
      {song ? (
        <div className="repeat-tapes-layout">
          <figure className="repeat-deck">
            <TapeDeck
              title={song.name}
              subtitle={song.artist || 'Unknown artist'}
              picture={
                <Frame
                  image={cover(song, 'tracks')}
                  name={song.name}
                  identity={artistIdentity(song)}
                  width="96px"
                />
              }
              color={color(song)}
              counter={number(song.count)}
              reels="play"
              turn={`${reelTurn(song.count, top)}ms`}
              level={song.count / top}
            />
            <figcaption>
              {openEntity ? (
                <button
                  type="button"
                  className="ui-button is-text repeat-deck-song"
                  onClick={() => openEntity({ kind: 'track', item: song })}
                >
                  <strong>{song.name}</strong>
                </button>
              ) : (
                <strong>{song.name}</strong>
              )}
              {song.artist && ` by ${song.artist}`}: {listens(song.count)},
              number {rank} in this selection. The more you played a song, the
              faster its reels turn.
            </figcaption>
            {openEntity && (
              <div className="repeat-deck-actions">
                <Button
                  variant="secondary"
                  size="compact"
                  onClick={() => openEntity({ kind: 'track', item: song })}
                >
                  {report.filters.content === 'music'
                    ? 'Song details'
                    : 'Track details'}
                </Button>
              </div>
            )}
          </figure>
          <ol className="repeat-rack" aria-label={`${noun} on repeat`}>
            {songs.map((item, index) => (
              <li key={item.key}>
                <button
                  type="button"
                  className="kit-spine-button repeat-tape"
                  aria-current={index === at ? 'true' : undefined}
                  onClick={() => setPicked(index)}
                >
                  <TapeSpine
                    title={item.name}
                    sub={item.artist || 'Unknown artist'}
                    color={color(item)}
                    current={index === at}
                    index={index}
                    side={listens(item.count)}
                    level={item.count / top}
                  />
                </button>
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <p className="repeat-empty">
          No {noun.toLowerCase()} recorded in this selection.
        </p>
      )}
    </section>
  );
}
