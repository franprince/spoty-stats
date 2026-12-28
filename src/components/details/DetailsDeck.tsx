import { useId, type CSSProperties } from 'react';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { hours, number } from '../../api';
import { createFormatterCache } from '../../shared/intl-cache';
import type {
  AlbumArtwork,
  CatalogKind,
  CatalogListItem,
  EntityDetailItem,
  EntityDetails as Detail,
} from '../../shared/types';
import { Artwork, SpotifyLink } from '../Artwork';
import { sentence } from '../explore/format';
import { selectionLabel } from '../filters/selection-label';
import { nameFit } from '../home/deck-copy';
import { Frame } from '../home/Frame';
import { monthName, shareText, shortMonthName } from '../home/format';
import { pillText } from '../motion/certification';
import { Equalizer } from '../motion/Equalizer';
import { identityColor } from '../motion/identityColor';
import { Odometer } from '../motion/Odometer';
import { TierPill } from '../motion/TierPill';
import { Vinyl } from '../motion/Vinyl';
import { Waveform } from '../motion/Waveform';
import { ArtistArt } from '../artwork/ArtistArt';
import { useArtistFrame } from '../artwork/frames';
import { FrameToggle } from '../artwork/FrameToggle';
import {
  FrameEditorPanel,
  useFrameFocusReturn,
} from '../artwork/FrameEditorPanel';
import {
  busiestMonth,
  certification,
  chartPeak,
  detailsIdentity,
  monthBars,
  numberOneRuns,
  waveSummary,
} from './deck-model';

const mediumDateFormat = createFormatterCache(
  (timeZone: string) =>
    new Intl.DateTimeFormat(undefined, {
      timeZone,
      dateStyle: 'medium',
    }),
);

const KIND_NAME: Record<CatalogKind, string> = {
  artist: 'Artist',
  track: 'Song',
  album: 'Album',
};
const KIND_PLURAL: Record<CatalogKind, string> = {
  artist: 'artists',
  track: 'songs',
  album: 'albums',
};
const TIER_NAME = {
  bronze: 'Bronze',
  silver: 'Silver',
  gold: 'Gold',
  archive: 'Archive',
} as const;

/** Fewer months than this draw no wave: a bar or two is a block, not a
 * shape, and the figures above already say it. */
const WAVE_MONTHS = 3;

/** Under ten hours keeps a decimal; past that, whole hours, as on Home. */
const measuredHours = (ms: number) =>
  ms < 36_000_000 ? hours(ms) : number(Math.round(ms / 3_600_000));
const ordinal = (rank: number) => `#${number(rank)}`;

function DetailsDeckTop({
  kind,
  item,
  data,
  catalog,
  albumArtwork,
  query,
  allHistory,
  onOpenJourney,
  onSelectEntity,
  name,
  artist,
  identity,
}: {
  kind: CatalogKind;
  item: EntityDetailItem;
  data: Detail | undefined;
  catalog: CatalogListItem | null | undefined;
  albumArtwork: AlbumArtwork | null | undefined;
  query: string;
  allHistory: boolean;
  onOpenJourney?: () => void;
  onSelectEntity?: (kind: CatalogKind, item: EntityDetailItem) => void;
  name: string;
  artist: string;
  identity: string;
}) {
  const framing = useArtistFrame(kind === 'artist' ? identity : '');
  const isFraming = kind === 'artist' && framing.editing;
  const frameTriggerRef = useFrameFocusReturn(
    kind === 'artist' ? identity : null,
    isFraming,
  );
  const fit = nameFit(name);
  const image =
    catalog?.overrides?.image === null
      ? null
      : catalog?.image || albumArtwork?.image || null;
  const artistKey = data?.artist_key || null;
  const primaryAlbum = kind === 'track' ? (data?.albums[0] ?? null) : null;
  const fallbackAlbum =
    catalog && 'album' in catalog && typeof catalog.album === 'string'
      ? catalog.album
      : null;
  const albumName = primaryAlbum?.name ?? fallbackAlbum;
  const cert = data && certification(kind, data.events, allHistory);

  return (
    <div className="details-deck-top" data-framing={isFraming ? '' : undefined}>
      <div className="details-art">
        {kind === 'artist' ? (
          <ArtistArt
            control={framing}
            artistKey={identity}
            image={image}
            name={name}
          />
        ) : image ? (
          <Artwork
            item={catalog}
            fallbackImage={albumArtwork?.image}
            name={name}
            large
          />
        ) : (
          // No saved picture: the initials on its colour, as Home's deck.
          <Frame image={null} name={name} identity={identity} width="220px" />
        )}
      </div>
      <div className="details-meta">
        {isFraming ? (
          <>
            <h2 id="entity-title" className="sr-only" tabIndex={-1}>
              {name}
            </h2>
            <FrameEditorPanel
              artistKey={identity}
              name={name}
              control={framing}
            />
          </>
        ) : (
          <>
            <p className="details-kicker">
              <Equalizer share={1} bars={4} />{' '}
              <strong>{KIND_NAME[kind]}</strong> ·{' '}
              <span>{selectionLabel(query)}</span>
            </p>
            <h2
              id="entity-title"
              className="details-name"
              // Focus lands here when going Back removes the control that had it.
              tabIndex={-1}
              data-cjk={fit.cjk ? '' : undefined}
              data-long={fit.long ? '' : undefined}
            >
              {name}
            </h2>
            {kind !== 'artist' && (artist || albumName) && (
              <p className="details-by">
                {artist &&
                  (artistKey && onSelectEntity ? (
                    <button
                      key={`artist:${artistKey}`}
                      type="button"
                      className="details-by-link"
                      onClick={() =>
                        onSelectEntity('artist', {
                          key: artistKey,
                          name: artist,
                          artist,
                        })
                      }
                    >
                      <span>{artist}</span>
                      <ChevronRight
                        size={14}
                        className="details-by-chevron"
                        aria-hidden="true"
                      />
                    </button>
                  ) : (
                    artist
                  ))}
                {kind === 'track' && albumName && (
                  <>
                    {artist && (
                      <span className="details-by-sep" aria-hidden="true">
                        ·
                      </span>
                    )}
                    {primaryAlbum?.key && onSelectEntity ? (
                      <button
                        key={`album:${primaryAlbum.key}`}
                        type="button"
                        className="details-by-link"
                        onClick={() => onSelectEntity('album', primaryAlbum)}
                      >
                        <span>{primaryAlbum.name}</span>
                        <ChevronRight
                          size={14}
                          className="details-by-chevron"
                          aria-hidden="true"
                        />
                      </button>
                    ) : (
                      <span>{albumName}</span>
                    )}
                  </>
                )}
              </p>
            )}
            {(kind === 'artist' || onOpenJourney) && (
              <div className="details-actions">
                {kind === 'artist' && (
                  <FrameToggle control={framing} buttonRef={frameTriggerRef} />
                )}
                {onOpenJourney && (
                  <button
                    type="button"
                    className="details-journey-pill"
                    onClick={onOpenJourney}
                  >
                    <span>Discovery journey</span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
            {data && (
              <dl className="details-figs">
                {!!data.selection_events && (
                  <div className="details-share">
                    <dt>
                      of your{' '}
                      {sentence(data.selection_events, 'counted listen')}
                    </dt>
                    <dd>
                      <Odometer
                        value={shareText(data.events / data.selection_events)}
                      />
                    </dd>
                  </div>
                )}
                <div>
                  <dt>counted listens</dt>
                  <dd>{number(data.events)}</dd>
                </div>
                <div>
                  <dt>
                    measured hours
                    {data.measured_events > 0 &&
                      ` over ${sentence(data.measured_events, 'timed listen')}`}
                  </dt>
                  <dd>
                    {data.measured_events
                      ? measuredHours(data.measured_ms)
                      : 'unknown'}
                  </dd>
                </div>
              </dl>
            )}
            {data && cert && (
              <div className="details-cert">
                {/* The record repeats the picture: the words beside it are read. */}
                <span className="details-vinyl" aria-hidden="true">
                  <Vinyl
                    size="60px"
                    tier={cert.tier ?? undefined}
                    progress={cert.progress}
                    spin={cert.tier !== null}
                    turn="4800ms"
                    label={
                      kind === 'artist' ? (
                        <ArtistArt
                          control={framing}
                          artistKey={identity}
                          name={name}
                          image={image}
                          compact
                          width="32px"
                        />
                      ) : (
                        <Frame
                          image={image}
                          name={name}
                          identity={identity}
                          width="32px"
                        />
                      )
                    }
                  />
                </span>
                <p className="details-cert-words">
                  {cert.tier && cert.mark !== null ? (
                    <>
                      <TierPill
                        tier={cert.tier}
                        text={pillText({
                          kind: cert.rule,
                          threshold: cert.mark,
                        })}
                        spoken={`Certified ${TIER_NAME[cert.tier].toLowerCase()} at ${number(cert.mark)} counted listens`}
                      />{' '}
                      <b aria-hidden="true">{TIER_NAME[cert.tier]}</b>
                    </>
                  ) : (
                    <b>
                      {cert.next === null
                        ? 'Not certified in this selection'
                        : 'Not certified yet'}
                    </b>
                  )}
                  {cert.next !== null && (
                    <span>
                      <span aria-hidden="true">
                        {number(cert.next - data.events)} more to{' '}
                        {pillText({ kind: cert.rule, threshold: cert.next })}
                      </span>
                      <span className="sr-only">
                        {number(cert.next - data.events)} more to{' '}
                        {number(cert.next)} counted listens
                      </span>
                    </span>
                  )}
                  <span className="details-cert-rule">
                    {kind === 'track' ? 'A song' : `An ${kind}`} is certified at{' '}
                    {kind === 'track'
                      ? '250, 500 and 1,000'
                      : '1,000, 5,000 and 10,000'}{' '}
                    counted listens.
                  </span>
                </p>
              </div>
            )}
            <SpotifyLink
              item={catalog}
              uri={kind === 'track' ? (item.uri ?? null) : null}
              name={name}
            />
          </>
        )}
      </div>
    </div>
  );
}

/**
 * The details' head as Home's Now playing deck: one tile lit in the entity's
 * colour, its picture beside the name, the share and figures, its
 * certification, then its own waveform of months across the bottom with the
 * first and last listens and its chart peak. Before the details arrive it
 * shows what the opener already knows: the picture and the name.
 */
export function DetailsDeck({
  kind,
  item,
  data,
  catalog,
  albumArtwork,
  query,
  timezone,
  allHistory,
  onOpenJourney,
  onSelectEntity,
}: {
  kind: CatalogKind;
  item: EntityDetailItem;
  data: Detail | undefined;
  catalog: CatalogListItem | null | undefined;
  albumArtwork: AlbumArtwork | null | undefined;
  query: string;
  timezone: string;
  allHistory: boolean;
  onOpenJourney?: () => void;
  onSelectEntity?: (kind: CatalogKind, item: EntityDetailItem) => void;
}) {
  const keyId = useId();
  const name = data?.name ?? item.name;
  const artist = data?.artist ?? item.artist ?? '';
  const identity = detailsIdentity(kind, {
    key: data?.key ?? item.key,
    artist,
  });
  const color = identityColor(identity);
  const months = data?.months ?? [];
  const busiest = busiestMonth(months);
  const peak = chartPeak(months);
  const date = (s: string) =>
    mediumDateFormat.get(timezone).format(new Date(s));
  return (
    <div
      className="details-deck"
      style={{ '--deck-color': color } as CSSProperties}
    >
      <DetailsDeckTop
        kind={kind}
        item={item}
        data={data}
        catalog={catalog}
        albumArtwork={albumArtwork}
        query={query}
        allHistory={allHistory}
        onOpenJourney={onOpenJourney}
        onSelectEntity={onSelectEntity}
        name={name}
        artist={artist}
        identity={identity}
      />
      {data && (
        <div className="details-wave">
          {months.length >= WAVE_MONTHS && (
            <>
              <h3 className="sr-only">Counted listens per month</h3>
              <Waveform
                readOnly
                look="mirrored"
                className="details-wave-bars"
                bars={monthBars(months, color)}
                bands={numberOneRuns(months, color)}
                selected={busiest?.month ?? null}
                tag={
                  busiest
                    ? {
                        title: 'Most listens',
                        text: `${shortMonthName(busiest.month)} · ${number(busiest.events)}`,
                      }
                    : undefined
                }
                label={waveSummary(months)}
                describedBy={keyId}
              />
            </>
          )}
          <div className="ui-deck-clock details-clock">
            <p>
              <span className="ui-deck-clock-figure details-clock-figure">
                {date(data.first)}
              </span>
              <span>first recorded</span>
            </p>
            <p>
              <span className="ui-deck-clock-figure details-clock-figure">
                {date(data.last)}
              </span>
              <span>last recorded</span>
            </p>
            {peak && (
              <p className="ui-deck-clock-callout details-clock-peak">
                <span className="ui-deck-clock-figure details-clock-figure">
                  {ordinal(peak.rank)}
                </span>
                <span>
                  chart peak among your {KIND_PLURAL[kind]}, first in{' '}
                  {monthName(peak.first)}
                  {peak.months > 1 &&
                    `; ${number(peak.months)} months at ${ordinal(peak.rank)}`}
                </span>
              </p>
            )}
          </div>
          {months.length >= WAVE_MONTHS && (
            <p id={keyId} className="ui-wave-key details-wave-key">
              Each bar is one month, as tall as its counted listens; a gap had
              none. A band runs under its months at number one among your{' '}
              {KIND_PLURAL[kind]}.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
