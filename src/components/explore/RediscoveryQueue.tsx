import { QueryFeedback } from '../QueryFeedback';
import {
  useCallback,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Download, RotateCcw } from 'lucide-react';
import { api, number } from '../../api';
import { navigation, viewQuery } from '../../navigation';
import type { RediscoveryItem } from '../../shared/explore';
import { formatCalendarDate } from '../../shared/format';
import { SpotifyLink } from '../Artwork';
import {
  EntityDetailsDialog,
  type EntityDetailTarget,
} from '../EntityDetailsDialog';
import { Frame } from '../home/Frame';
import { identityColor } from '../motion/identityColor';
import { MomentReplay } from '../motion/MomentReplay';
import { useMotionPreference } from '../motion/motion-preference';
import { Sleeve } from '../motion/Sleeve';
import { scrollDeckIntoView } from '../motion/TapeDeckTransport';
import { useMoment } from '../motion/useMoment';
import { ArtworkLookup } from './ArtworkLookup';
import './crate.css';

/** Sleeves standing behind the front one. */
const BEHIND = 3;
const rediscoveryFilters = navigation
  .find((item) => item.id === 'explore')!
  .sections.find((item) => item.id === 'rediscovery')!.view.filters;

const SPOTIFY_TRACK_URI = /^spotify:track:[a-zA-Z0-9]{22}$/;

function extractExportableUris(items: RediscoveryItem[]): {
  uris: string[];
  validTrackCount: number;
} {
  const validUris = items
    .map((item) => item.uri)
    .filter((uri): uri is string => !!uri && SPOTIFY_TRACK_URI.test(uri));
  return {
    uris: [...new Set(validUris)],
    validTrackCount: validUris.length,
  };
}

function downloadUris(uris: string[]) {
  if (uris.length === 0) return;
  const blob = new Blob([uris.join('\n') + '\n'], {
    type: 'text/plain;charset=utf-8',
  });
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = 'rediscovery-spotify-uris.txt';
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
const trackIdOf = (item: RediscoveryItem) =>
  item.uri?.match(/^spotify:track:([a-zA-Z0-9]{22})$/)?.[1] ?? null;
const pictureOf = (item: RediscoveryItem) =>
  item.catalog?.overrides?.image === null
    ? null
    : (item.catalog?.image ?? null);
const pad = (n: number) => String(n).padStart(2, '0');

/** A sleeve's art: the track's cover, or its artist's initials. */
function Cover({ item, width }: { item: RediscoveryItem; width: string }) {
  return (
    <Frame
      image={pictureOf(item)}
      name={item.title}
      identity={item.artist_key}
      width={width}
    />
  );
}

/**
 * Explore › Rediscovery as a crate of sleeves: former favorites you haven't
 * pulled in a while, flipped through one at a time. The front sleeve flips
 * in on every flip; its liner notes beside it keep the Spotify link, the
 * artist's journey, the counts and the cover lookup. Every record in the
 * crate is listed below it, and the URI download stays.
 */
export function RediscoveryQueue({
  active,
  query,
  onArtistJourney,
}: {
  active: boolean;
  query: string;
  onArtistJourney: (key: string) => void;
}) {
  const [detail, setDetail] = useState<EntityDetailTarget | null>(null);
  const closeDetail = useCallback(() => setDetail(null), []);
  const handleOpenJourney = useCallback(
    (artistKey: string) => {
      setDetail(null);
      onArtistJourney(artistKey);
    },
    [onArtistJourney],
  );
  const detailParams = new URLSearchParams(
    viewQuery(query, rediscoveryFilters),
  );
  detailParams.set('content', 'music');
  const detailQuery = detailParams.toString();
  const timezone = detailParams.get('timezone') || 'UTC';
  const rediscovery = useQuery({
    queryKey: ['explore-rediscovery', query],
    queryFn: ({ signal }) =>
      api<{ anchor: string | null; items: RediscoveryItem[] }>(
        '/api/explore/rediscovery?' + new URLSearchParams(query),
        { signal },
      ),
    enabled: active,
  });
  const downloadNoteId = useId();
  const [front, setFront] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const root = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const { reducedMotion } = useMotionPreference();
  const items = rediscovery.data?.items ?? [];
  const { uris: exportableUris, validTrackCount } =
    extractExportableUris(items);
  const moment = useMoment('explore-rediscovery', root, {
    ready: active && items.length > 0,
  });
  if (!active) return null;
  const count = items.length;
  const downloadNote =
    count === 0
      ? null
      : validTrackCount === 0
        ? 'No Spotify URIs in this queue. Standard Spotify exports omit track URIs.'
        : validTrackCount < count
          ? `${number(validTrackCount)} of ${number(count)} tracks in this queue ${validTrackCount === 1 ? 'has' : 'have'} a valid Spotify URI.`
          : null;
  const at = count ? ((front % count) + count) % count : 0;
  const item = items[at];
  const flip = (to: number) => {
    setFront(((to % count) + count) % count);
    setFlipped(true);
  };
  const pick = (to: number, scroll: boolean) => {
    flip(to);
    // Bring the crate stage into view for a pointer only, so a keyboard's
    // focus never stays behind off screen.
    if (scroll) scrollDeckIntoView(stage.current, reducedMotion);
  };
  const keys = (event: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    flip(at + step);
  };
  const trackId = item ? trackIdOf(item) : null;
  return (
    <>
      <QueryFeedback
        query={rediscovery}
        label="Reading your archive…"
        layout="table"
      />
      <section
        ref={root}
        className="crate"
        aria-labelledby="crate-title"
        data-moment={moment.state}
      >
        <div>
          <h2 className="sr-only" id="crate-title">
            Rediscovery queue
          </h2>
          <div className="crate-lede">
            <p>
              Former favorites with at least three counted plays and no counted
              play in the 90 days before your latest recorded music day. This
              uses your full music archive.
            </p>
            <div className="crate-actions">
              {count > 0 && (
                <button
                  type="button"
                  className="explore-download"
                  disabled={exportableUris.length === 0}
                  aria-describedby={downloadNote ? downloadNoteId : undefined}
                  onClick={() => downloadUris(exportableUris)}
                >
                  <Download size={16} aria-hidden="true" /> Download Spotify URI
                  list
                </button>
              )}
              {count > 0 && <MomentReplay moment={moment} />}
            </div>
            {downloadNote && (
              <p id={downloadNoteId} className="crate-download-note">
                {downloadNote}
              </p>
            )}
          </div>
        </div>
        {rediscovery.data && (
          <>
            <div className="explore-reference">
              <RotateCcw size={16} aria-hidden="true" /> Reference day{' '}
              <strong>
                {rediscovery.data.anchor
                  ? formatCalendarDate(rediscovery.data.anchor)
                  : 'No recorded music'}
              </strong>
            </div>
            {item ? (
              <>
                <div ref={stage} className="crate-body">
                  <div
                    className="crate-box"
                    role="group"
                    aria-label="The crate"
                    onKeyDown={keys}
                  >
                    <div className="crate-stack">
                      {Array.from(
                        { length: Math.min(BEHIND, count - 1) },
                        (_, k) => items[(at + k + 1) % count],
                      ).map((behind, k) => (
                        <span
                          key={`${behind.key}:${k}`}
                          className="crate-behind"
                          aria-hidden="true"
                          style={{ '--k': k + 1 } as CSSProperties}
                        >
                          <Cover item={behind} width="300px" />
                        </span>
                      ))}
                      <Sleeve
                        key={item.key}
                        className="crate-front"
                        size="100%"
                        art={<Cover item={item} width="360px" />}
                        enter={flipped}
                      />
                      <span className="crate-lip" aria-hidden="true" />
                    </div>
                    <div className="crate-controls">
                      <button
                        type="button"
                        className="crate-flip"
                        onClick={() => flip(at - 1)}
                      >
                        <ChevronLeft size={16} aria-hidden="true" /> Previous
                      </button>
                      <span className="crate-count" aria-live="polite">
                        {at + 1} of {count}
                      </span>
                      <button
                        type="button"
                        className="crate-flip"
                        onClick={() => flip(at + 1)}
                      >
                        Next <ChevronRight size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <article
                    className="crate-liner"
                    aria-label="The record at the front"
                    style={
                      {
                        '--c': identityColor(item.artist_key),
                      } as CSSProperties
                    }
                  >
                    <span className="ui-kicker is-accent">
                      FORMER FAVORITE · {pad(at + 1)}
                    </span>
                    <h3>
                      <button
                        type="button"
                        className="ui-button is-text"
                        onClick={() =>
                          setDetail({
                            kind: 'track',
                            item: {
                              key: item.key,
                              name: item.title,
                              artist: item.artist,
                              uri: item.uri,
                              catalog: item.catalog,
                            },
                          })
                        }
                      >
                        {item.title}
                      </button>
                    </h3>
                    <div className="crate-artist-actions">
                      <button
                        type="button"
                        className="ui-button is-text"
                        onClick={() =>
                          setDetail({
                            kind: 'artist',
                            item: {
                              key: item.artist_key,
                              name: item.artist,
                            },
                          })
                        }
                      >
                        {item.artist}
                      </button>
                    </div>
                    <dl className="crate-facts">
                      <div>
                        <dt>Recorded plays</dt>
                        <dd>{number(item.plays)}</dd>
                      </div>
                      <div>
                        <dt>Days away</dt>
                        <dd>{number(item.days_away)}</dd>
                      </div>
                    </dl>
                    <small>
                      Last heard {formatCalendarDate(item.last_day)}
                    </small>
                    {trackId && (
                      <div className="crate-liner-actions">
                        {!item.catalog?.image && (
                          <ArtworkLookup
                            key={`track:${trackId}`}
                            kind="track"
                            id={trackId}
                          />
                        )}
                        <SpotifyLink uri={item.uri} name={item.title} />
                      </div>
                    )}
                  </article>
                </div>
                <div className="crate-index">
                  <h3>In the crate</h3>
                  <ol>
                    {items.map((entry, k) => (
                      <li key={entry.key}>
                        <button
                          type="button"
                          aria-current={k === at ? 'true' : undefined}
                          onClick={(event) => pick(k, event.detail > 0)}
                        >
                          <span className="crate-index-number">
                            {pad(k + 1)}
                          </span>
                          <span className="crate-index-title">
                            {entry.title}
                          </span>
                          <small>{entry.artist}</small>
                        </button>
                      </li>
                    ))}
                  </ol>
                </div>
              </>
            ) : (
              <div className="ui-empty is-inset">
                <RotateCcw size={30} aria-hidden="true" />
                <h3>No former favorites meet this rule yet.</h3>
                <p>
                  Keep listening and your archive will reveal what is ready for
                  another spin.
                </p>
              </div>
            )}
            <p className="explore-footnote">
              The download includes only tracks with valid Spotify URIs. Local
              or unresolved tracks remain visible. Select a track or artist to
              inspect listening details. This is a suggestion from your archive,
              not a Spotify recommendation.
            </p>
          </>
        )}
      </section>
      <EntityDetailsDialog
        detail={detail}
        query={detailQuery}
        timezone={timezone}
        onClose={closeDetail}
        onOpenJourney={handleOpenJourney}
      />
    </>
  );
}
