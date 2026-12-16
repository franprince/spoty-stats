import { useMemo, useState } from 'react';
import type {
  ListeningStories,
  StoryMonth,
  StoryValue,
} from '../../shared/listening-stories';
import { StoryArtwork } from './StoryArtwork';
import { identityColor } from '../motion/identityColor';
import { EntityDetails } from '../EntityDetails';

export function MonthStage({
  month,
  months,
  media = {},
  reducedMotion,
  query,
}: {
  month?: StoryMonth;
  months: StoryMonth[];
  media?: ListeningStories['media'];
  reducedMotion: boolean;
  query: string;
}) {
  const [detail, setDetail] = useState<{
    kind: 'artist' | 'album';
    key: string;
    name: string;
    artist: string;
    events: number;
    ms: number;
  } | null>(null);
  const leaders = (
    month?.leaders ||
    month?.artists.filter((item) => item.key !== 'other') ||
    []
  ).slice(0, 6);
  const lead = leaders[0];
  const albums = month?.albums || [];
  const monthIndex = months.findIndex((item) => item.month === month?.month);
  const pool = [
    ...new Map(
      months
        .slice(Math.max(0, monthIndex - 1), monthIndex + 2)
        .flatMap(
          (item) =>
            item.leaders ||
            item.artists.filter((artist) => artist.key !== 'other').slice(0, 6),
        )
        .map((item) => [item.key, item]),
    ).values(),
  ];
  const maxShare = useMemo(
    () =>
      Math.max(
        0.01,
        ...months.flatMap((item) =>
          (
            item.leaders ||
            item.artists.filter((artist) => artist.key !== 'other')
          ).map((entry) => entry.share),
        ),
      ),
    [months],
  );
  const openArtist = (item: StoryValue) =>
    setDetail({
      kind: 'artist',
      key: item.key,
      name: item.name,
      artist: item.name,
      events: item.events,
      ms: item.measured_ms,
    });
  return (
    <div className={`month-stage${reducedMotion ? ' motion-off' : ''}`}>
      <div className="month-stage-main">
        <div className="month-cover-scene">
          {albums.slice(0, 3).map((album, index) => (
            <button
              key={`stack:${index}`}
              className={`month-cover-layer layer-${index}`}
              onClick={() =>
                setDetail({
                  kind: 'album',
                  key: album.key,
                  name: album.name,
                  artist: album.artist,
                  events: album.events,
                  ms: album.measured_ms,
                })
              }
              aria-label={`View ${album.name}`}
            >
              <StoryArtwork image={album.image} name={album.name} />
            </button>
          ))}
          {lead && (
            <button
              className="month-portrait"
              onClick={() => openArtist(lead)}
              aria-label={`View ${lead.name}`}
            >
              <StoryArtwork
                media={media[`artist:${lead.key}`]}
                name={lead.name}
                identity={lead.key}
              />
            </button>
          )}
          {!lead && (
            <div className="month-empty-record">
              <StoryArtwork name="No recorded listening" />
              <span>
                No recorded events this month.
                <br />
                Completeness unknown.
              </span>
            </div>
          )}
          {lead && (
            <div className="month-spotlight">
              <span>
                {leaders.filter((item) => item.events === lead.events).length >
                1
                  ? 'One of this month’s co-leaders'
                  : month?.leaders
                    ? 'Most recorded this month'
                    : 'Artist spotlight'}
              </span>
              <strong>{lead.name}</strong>
              <span>
                {(lead.share * 100).toFixed(1)}% of recorded events{' '}
                {media[`artist:${lead.key}`]?.artwork_kind === 'album'
                  ? '· representative album cover'
                  : ''}
              </span>
            </div>
          )}
        </div>
        <div className="month-ranking">
          <div className="month-ranking-title">
            <span>IN ROTATION</span>
            <span>Event share</span>
          </div>
          <div
            className="month-rank-stage"
            style={{ height: Math.max(1, leaders.length) * 67 }}
            role="group"
            aria-label="Monthly artist ranking"
          >
            {pool.map((artist) => {
              const rank = leaders.findIndex((item) => item.key === artist.key);
              const current = leaders[rank];
              return (
                <button
                  key={artist.key}
                  tabIndex={rank < 0 ? -1 : 0}
                  aria-hidden={rank < 0}
                  className="month-rank-row"
                  onClick={() => current && openArtist(current)}
                  style={{
                    transform: `translateY(${rank < 0 ? 6 * 67 : rank * 67}px)`,
                    opacity: rank < 0 ? 0 : 1,
                    pointerEvents: rank < 0 ? 'none' : undefined,
                  }}
                >
                  <span className="month-rank-number">
                    {current
                      ? 1 +
                        leaders.filter((item) => item.events > current.events)
                          .length
                      : ''}
                  </span>
                  <StoryArtwork
                    media={media[`artist:${artist.key}`]}
                    name={artist.name}
                    identity={artist.key}
                  />
                  <span className="month-rank-content">
                    <span className="month-rank-copy">
                      <strong>{artist.name}</strong>
                      <span>{((current?.share || 0) * 100).toFixed(1)}%</span>
                    </span>
                    <span className="month-rank-track">
                      <span
                        style={{
                          width: `${((current?.share || 0) / maxShare) * 100}%`,
                          background: identityColor(artist.key),
                        }}
                      />
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <span className="month-ranking-note">
            Bars keep one scale as the months change.
          </span>
        </div>
      </div>
      {!!albums.length && (
        <div className="month-albums">
          <div className="month-albums-heading">
            <h3>The records behind the month</h3>
            <span>{month?.month}</span>
          </div>
          <div className="month-album-shelf">
            {albums.map((album) => (
              <button
                key={album.key}
                onClick={() =>
                  setDetail({
                    kind: 'album',
                    key: album.key,
                    name: album.name,
                    artist: album.artist,
                    events: album.events,
                    ms: album.measured_ms,
                  })
                }
              >
                <StoryArtwork
                  image={album.image}
                  name={album.name}
                  identity={album.key}
                />
                <strong>{album.name}</strong>
                <span>{album.artist}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {detail && (
        <EntityDetails
          kind={detail.kind}
          item={{
            key: detail.key,
            name: detail.name,
            artist: detail.artist,
            uri: null,
            count: detail.events,
            measured_ms: detail.ms,
            measured_events: 0,
            first_observed: '',
          }}
          query={query}
          timezone={new URLSearchParams(query).get('timezone') || 'UTC'}
          close={() => setDetail(null)}
        />
      )}
    </div>
  );
}
