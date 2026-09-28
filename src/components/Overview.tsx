import { useState, type CSSProperties } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, Play, Disc3, Clock3, ArrowRight } from 'lucide-react';
import type { CatalogKind, Ranking, Report } from '../shared/types';
import { hours, number } from '../api';
import { Artwork } from './Artwork';
import { EntityDetails } from './EntityDetails';
import {
  useMotionPreference,
  useStoryPlayback,
} from './motion/useStoryPlayback';
import { StoryControls, MotionPreference } from './motion/StoryControls';
import { identityColor } from './motion/identityColor';
import './overview-visual.css';

export function Overview({
  report,
  navigate,
}: {
  report: Report;
  navigate?: (tab: string) => void;
}) {
  const { reducedMotion } = useMotionPreference();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detail, setDetail] = useState<{
    kind: CatalogKind;
    item: Ranking;
  } | null>(null);
  const { summary: s } = report;
  const query = new URLSearchParams(
    Object.entries(report.filters).map(([k, v]) => [k, String(v)]),
  ).toString();
  const albums = report.albums.length ? report.albums : report.tracks;
  const albumKind = report.albums.length ? 'album' : 'track';
  const covers = [
    ...new Map(
      [...report.albums, ...report.tracks]
        .filter((item) => item.catalog?.image || item.album_artwork?.image)
        .map((item) => [
          item.catalog?.image || item.album_artwork?.image,
          item,
        ]),
    ).values(),
  ].slice(0, 6);
  const featureArtist =
    report.artists.find((item) => item.catalog?.image) || report.artists[0];
  const monthly = report.daily.length > 180;
  const buckets = new Map<string, { date: string; hours: number }>();
  for (const day of report.daily) {
    const date = monthly ? day.date.slice(0, 7) : day.date;
    const item = buckets.get(date) || { date, hours: 0 };
    item.hours += day.measured_ms / 3600000;
    buckets.set(date, item);
  }
  const data = [...buckets.values()];
  return (
    <div className="visual-overview" data-reduced-motion={reducedMotion}>
      <section className="collection-hero">
        <div className="collection-copy">
          <span className="eyebrow">YOUR PERSONAL LINER NOTES</span>
          <h2>
            A life,
            <br />
            in <em>rotation.</em>
          </h2>
          <p>
            The faces, records and changing favorites behind your listening.
          </p>
          {navigate && (
            <button
              className="collection-watch"
              onClick={() => navigate('stories')}
            >
              <Play size={17} fill="currentColor" /> Watch your listening story{' '}
              <ArrowRight size={17} />
            </button>
          )}
          <div className="collection-counts">
            <span>
              <strong>{number(s.unique_artists)}</strong> artists
            </span>
            <span>
              <strong>{hours(s.measured_ms)}</strong> measured hours
            </span>
          </div>
        </div>
        <div
          className="collection-collage"
          aria-label="Artwork from your selected listening history"
        >
          {featureArtist && (
            <div className="collection-portrait">
              <Artwork
                item={featureArtist.catalog}
                name={featureArtist.name}
                artist
              />
              <div className="collection-portrait-caption">
                <small>IN YOUR COLLECTION</small>
                <strong>{featureArtist.name}</strong>
              </div>
            </div>
          )}
          <div className="collection-records">
            {(covers.length ? covers : albums.slice(0, 4))
              .slice(0, 4)
              .map((item, i) => (
                <div className={'collection-cover cover-' + i} key={item.key}>
                  <Artwork
                    item={item.catalog}
                    fallbackImage={item.album_artwork?.image}
                    name={item.name}
                  />
                </div>
              ))}
          </div>
          <span className="collection-stamp" aria-hidden="true">
            YOUR
            <br />
            SOUND
            <br />
            TRACK <Disc3 size={18} />
          </span>
        </div>
      </section>
      <div
        className="collection-summary"
        aria-label="Selected listening summary"
      >
        <span>
          <Disc3 size={15} />
          <strong>{number(s.events)}</strong> recorded events
        </span>
        <span>
          <Clock3 size={15} />
          <strong>{number(s.active_days)}</strong> active days
        </span>
        <span>
          <strong>{number(s.unique_tracks)}</strong> tracks in this selection
        </span>
      </div>

      <section className="portrait-section">
        <div className="section-heading">
          <div>
            <span className="eyebrow">THE FAMILIAR FACES</span>
            <h2>In heavy rotation</h2>
          </div>
          {navigate && (
            <button
              className="text-button"
              onClick={() => navigate('rankings')}
            >
              All artists <ArrowUpRight size={16} />
            </button>
          )}
        </div>
        <div className="portrait-grid">
          {report.artists.slice(0, 6).map((artist) => (
            <article
              className="portrait-card"
              key={artist.key}
              style={
                {
                  '--portrait-color': identityColor(artist.key),
                } as CSSProperties
              }
            >
              <div className="portrait-image">
                <Artwork item={artist.catalog} name={artist.name} artist />
                <span className="portrait-number">
                  {String(
                    1 +
                      report.artists.filter((item) => item.count > artist.count)
                        .length,
                  ).padStart(2, '0')}
                </span>
              </div>
              <button
                className="portrait-name"
                onClick={() => setDetail({ kind: 'artist', item: artist })}
              >
                {artist.name}
                <ArrowUpRight size={14} />
              </button>
              <span>{number(artist.count)} recorded events</span>
            </article>
          ))}
        </div>
      </section>

      <div className="collection-feature-grid">
        <section className="album-shelf">
          <div className="section-heading">
            <div>
              <span className="eyebrow">PULL UP A RECORD</span>
              <h2>
                {albumKind === 'album'
                  ? 'Your album shelf'
                  : 'Tracks on repeat'}
              </h2>
            </div>
            <Disc3 size={22} />
          </div>
          <div className="sleeve-grid">
            {albums.slice(0, 6).map((album) => (
              <article className="sleeve-card" key={album.key}>
                <div className="sleeve-cover">
                  <Artwork
                    item={album.catalog}
                    fallbackImage={album.album_artwork?.image}
                    name={album.name}
                  />
                  <span>
                    {String(
                      1 +
                        albums.filter((item) => item.count > album.count)
                          .length,
                    ).padStart(2, '0')}
                  </span>
                </div>
                <button
                  onClick={() => setDetail({ kind: albumKind, item: album })}
                >
                  {album.name}
                </button>
                <p>{album.artist}</p>
                <small>{number(album.count)} events</small>
              </article>
            ))}
          </div>
          {!albums.length && (
            <p>
              Album artwork appears as it becomes available in your saved
              catalog.
            </p>
          )}
        </section>
        <RhythmStage report={report} />
      </div>

      <details
        className="overview-details panel"
        onToggle={(event) => setDetailsOpen(event.currentTarget.open)}
      >
        <summary>
          <span>More listening details</span>
          <small>Hours over time · weekly favorites · archive counts</small>
        </summary>
        <div className="overview-detail-stats">
          <span>
            <strong>{number(s.measured_events)}</strong> events with measured
            duration
          </span>
          <span>
            <strong>{number(s.first_observed_artists)}</strong> first recorded
            artists in this period
          </span>
          <span>
            <strong>{number(s.longest_observed_streak)}</strong> days in the
            longest observed streak
          </span>
        </div>
        {s.estimated_events > 0 && (
          <p className="notice">
            {number(s.estimated_events)} provisional events have track lengths
            totaling {hours(s.estimated_ms)} hours. Actual listening duration is
            unknown and excluded from measured time.
          </p>
        )}
        <div className="section-heading">
          <div>
            <h2>Your listening over time</h2>
            <p>
              {monthly ? 'Monthly' : 'Daily'} measured hours. Archive gaps may
              exist.
            </p>
          </div>
        </div>
        <div
          className="chart"
          role="img"
          aria-label="Measured listening hours over the selected period"
        >
          {detailsOpen && (
            <ResponsiveContainer
              width="100%"
              height="100%"
              initialDimension={{ width: 600, height: 300 }}
            >
              <AreaChart
                data={data}
                margin={{ top: 15, right: 12, bottom: 0, left: 0 }}
              >
                <CartesianGrid
                  stroke="var(--line)"
                  vertical={false}
                  strokeDasharray="4 5"
                />
                <XAxis
                  dataKey="date"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: 'var(--muted)', fontSize: 12 }}
                  minTickGap={45}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: 'var(--muted)', fontSize: 12 }}
                  width={42}
                />
                <Tooltip
                  contentStyle={{
                    background: 'var(--surface)',
                    border: '1px solid var(--line)',
                    color: 'var(--text)',
                    borderRadius: 12,
                  }}
                />
                <Area
                  type="linear"
                  dataKey="hours"
                  name="Measured hours"
                  stroke="var(--chart-green)"
                  fill="var(--accent-soft)"
                  strokeWidth={2.5}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
        <h3>Weekly favorites</h3>
        <p>
          Most recorded events in each Monday-based week. Boundary weeks may be
          partial.
        </p>
        <div className="week-grid">
          {report.weekly.map((w) => (
            <article key={w.week} className="week">
              <small>Week of {w.week}</small>
              <h3>{w.title}</h3>
              <p>{w.artist}</p>
              <strong>{number(w.count)} events</strong>
            </article>
          ))}
        </div>
      </details>
      {detail && (
        <EntityDetails
          kind={detail.kind}
          item={detail.item}
          query={query}
          timezone={report.filters.timezone}
          close={() => setDetail(null)}
        />
      )}
    </div>
  );
}

function RhythmStage({ report }: { report: Report }) {
  const { attachRef, ...playback } = useStoryPlayback({
    count: 24,
    datasetKey: JSON.stringify(report.filters),
    preservePositionOnResize: true,
    durationMs: 12000,
  });
  const rows = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    count: report.hours.find((row) => row.hour === hour)?.count || 0,
  }));
  const selected = rows[playback.index];
  const maximum = Math.max(1, ...rows.map((row) => row.count));
  return (
    <section
      ref={attachRef}
      className="rhythm-stage"
      data-reduced-motion={playback.reducedMotion}
    >
      <div className="section-heading">
        <div>
          <span className="eyebrow">FROM MIDNIGHT TO MIDNIGHT</span>
          <h2>Your daily rhythm</h2>
        </div>
        <MotionPreference />
      </div>
      <div className="rhythm-highlight">
        <strong>
          {String(selected.hour).padStart(2, '0')}
          <span>:00</span>
        </strong>
        <div>
          <b>{number(selected.count)}</b>
          <span>recorded events at this hour</span>
        </div>
      </div>
      <div
        className="rhythm-bars"
        role="group"
        aria-label="Listening events by hour"
      >
        {rows.map((row) => (
          <button
            key={row.hour}
            aria-label={
              String(row.hour).padStart(2, '0') +
              ':00 · ' +
              number(row.count) +
              ' recorded events'
            }
            aria-pressed={row.hour === selected.hour}
            onClick={() => playback.seek(row.hour)}
            style={
              {
                '--bar-height': (row.count / maximum) * 100 + '%',
              } as CSSProperties
            }
          >
            <span />
            <i>{row.hour % 6 === 0 ? String(row.hour).padStart(2, '0') : ''}</i>
          </button>
        ))}
      </div>
      <p className="rhythm-caption">
        All selected days combined · {report.filters.timezone}
      </p>
      <StoryControls
        playback={playback}
        label="Hour"
        valueLabel={String(selected.hour).padStart(2, '0') + ':00'}
      />
    </section>
  );
}
