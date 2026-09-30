import { lazy, Suspense, useState, type CSSProperties } from 'react';
import {
  ArrowUpRight,
  ArrowRight,
  Clock3,
  Disc3,
  Users,
  CalendarDays,
} from 'lucide-react';
import type { CatalogKind, Ranking, DashboardReport } from '../shared/types';
import { hours, number } from '../api';
import { Artwork } from './Artwork';
import './overview-visual.css';

const ListeningTrend = lazy(() => import('./ListeningTrend'));
const EntityDetails = lazy(() =>
  import('./EntityDetails').then((module) => ({
    default: module.EntityDetails,
  })),
);
type RankingKind = 'tracks' | 'artists' | 'albums';

export function Overview({
  report,
  navigate,
}: {
  report: DashboardReport;
  navigate?: (tab: string, kind?: RankingKind) => void;
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detail, setDetail] = useState<{
    kind: CatalogKind;
    item: Ranking;
  } | null>(null);
  const { summary: s } = report;
  const query = new URLSearchParams(
    Object.entries(report.filters).map(([k, v]) => [k, String(v)]),
  ).toString();
  const lead = report.artists[0];
  const songLabel = report.filters.content === 'music' ? 'songs' : 'tracks';
  const viewAll = (kind: RankingKind, label: string) =>
    navigate && (
      <button
        className="text-button"
        onClick={() => navigate('rankings', kind)}
      >
        {label} <ArrowUpRight size={15} aria-hidden="true" />
      </button>
    );
  const open = (kind: CatalogKind, item: Ranking) => setDetail({ kind, item });
  return (
    <div className="visual-overview" data-featured={!!lead}>
      {lead && (
        <section className="overview-focus">
          <div className="focus-copy">
            <span className="eyebrow">YOUR MOST RECORDED ARTIST</span>
            <h2>{lead.name}</h2>
            <p>
              {number(lead.count)} recorded events in this selection. A familiar
              name at the center of your listening.
            </p>
            <button onClick={() => open('artist', lead)}>
              Explore artist <ArrowUpRight size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="focus-art">
            <Artwork
              item={lead.catalog}
              name={lead.name}
              artist
              linked={false}
            />
          </div>
          <div className="focus-ranking" aria-hidden="true">
            <b>#1</b>
            <span>IN YOUR ROTATION</span>
            <i>✦</i>
          </div>
        </section>
      )}
      <div className="overview-metrics" aria-label="Selected listening summary">
        {[
          {
            label: 'Measured hours',
            value: s.measured_events ? hours(s.measured_ms) : 'Unknown',
            note: `${number(s.measured_events)} events with duration`,
            icon: Clock3,
          },
          {
            label: 'Recorded events',
            value: number(s.events),
            note: `${number(s.unique_tracks)} distinct tracks`,
            icon: Disc3,
          },
          {
            label: 'Artists',
            value: number(s.unique_artists),
            note: 'Source-credited names',
            icon: Users,
          },
          {
            label: 'Active days',
            value: number(s.active_days),
            note: 'Days with recorded events',
            icon: CalendarDays,
          },
        ].map((metric) => (
          <article className="overview-metric" key={metric.label}>
            <span>
              <metric.icon size={16} aria-hidden="true" />
              {metric.label}
            </span>
            <strong>{metric.value}</strong>
            <small>{metric.note}</small>
          </article>
        ))}
      </div>
      <section className="portrait-section">
        <div className="section-heading">
          <div>
            <span className="eyebrow">THE FAMILIAR FACES</span>
            <h2>Top artists</h2>
          </div>
          {viewAll('artists', 'All artists')}
        </div>
        <div className="portrait-grid">
          {report.artists.slice(0, 6).map((artist) => (
            <article className="portrait-card" key={artist.key}>
              <button
                className="portrait-image"
                aria-label={`View ${artist.name}`}
                onClick={() => open('artist', artist)}
              >
                <Artwork
                  item={artist.catalog}
                  name={artist.name}
                  artist
                  linked={false}
                />
                <span className="portrait-number">
                  {String(
                    1 +
                      report.artists.filter((item) => item.count > artist.count)
                        .length,
                  ).padStart(2, '0')}
                </span>
              </button>
              <button
                className="portrait-name"
                onClick={() => open('artist', artist)}
              >
                {artist.name}
                <ArrowUpRight size={14} aria-hidden="true" />
              </button>
              <span>{number(artist.count)} events</span>
            </article>
          ))}
        </div>
      </section>
      <div className="overview-library-grid">
        <section className="panel overview-songs">
          <div className="section-heading">
            <div>
              <span className="eyebrow">THE REPEAT FAVORITES</span>
              <h2>Top {songLabel}</h2>
            </div>
            {viewAll('tracks', `All ${songLabel}`)}
          </div>
          <ol className="overview-track-list">
            {report.tracks.slice(0, 5).map((item) => (
              <li key={item.key}>
                <span className="track-position">
                  {String(
                    1 +
                      report.tracks.filter((row) => row.count > item.count)
                        .length,
                  ).padStart(2, '0')}
                </span>
                <Artwork
                  item={item.catalog}
                  fallbackImage={item.album_artwork?.image}
                  name={item.name}
                  linked={false}
                />
                <div>
                  <button
                    className="name-button"
                    onClick={() => open('track', item)}
                  >
                    {item.name}
                  </button>
                  <small>{item.artist || 'Unknown artist'}</small>
                </div>
                <span className="track-count">
                  {number(item.count)}
                  <small>events</small>
                </span>
              </li>
            ))}
          </ol>
          {!report.tracks.length && (
            <p className="muted">No track names recorded in this selection.</p>
          )}
        </section>
        <section className="panel overview-albums">
          <div className="section-heading">
            <div>
              <span className="eyebrow">THE RECORD COLLECTION</span>
              <h2>Top albums</h2>
            </div>
            {viewAll('albums', 'All albums')}
          </div>
          <div className="sleeve-grid">
            {report.albums.slice(0, 3).map((item) => (
              <article className="sleeve-card" key={item.key}>
                <button
                  className="sleeve-cover"
                  aria-label={`View ${item.name}`}
                  onClick={() => open('album', item)}
                >
                  <Artwork
                    item={item.catalog}
                    fallbackImage={item.album_artwork?.image}
                    name={item.name}
                    linked={false}
                  />
                </button>
                <button
                  className="name-button"
                  onClick={() => open('album', item)}
                >
                  {item.name}
                </button>
                <p>{item.artist}</p>
                <small>{number(item.count)} events</small>
              </article>
            ))}
          </div>
          {!report.albums.length && (
            <p className="album-empty">
              Album names aren’t available in this selection. Your song and
              artist rankings still include every eligible event.
            </p>
          )}
          <p className="muted">Ranked from records that identify an album.</p>
        </section>
      </div>
      <div className="overview-pattern-grid">
        <DailyRhythm report={report} />
        {navigate && (
          <section className="overview-next">
            <span className="eyebrow">A DIFFERENT PERSPECTIVE</span>
            <h2>
              What changed
              <br />
              <em>along the way?</em>
            </h2>
            <p>
              Compare two periods to see which artists stayed, arrived or faded
              from your rotation.
            </p>
            <button onClick={() => navigate('explore')}>
              Compare periods <ArrowRight size={16} aria-hidden="true" />
            </button>
            <button
              className="text-button"
              onClick={() => navigate('on-repeat')}
            >
              Collect your favorites{' '}
              <ArrowUpRight size={15} aria-hidden="true" />
            </button>
          </section>
        )}
      </div>
      <details
        className="overview-details panel"
        onToggle={(event) => setDetailsOpen(event.currentTarget.open)}
      >
        <summary>
          <span>Listening over time & data notes</span>
          <small>Measured hours · archive context</small>
        </summary>
        {detailsOpen && (
          <>
            <div className="overview-detail-stats">
              <span>
                <strong>{number(s.measured_events)}</strong>events with measured
                duration
              </span>
              <span>
                <strong>{number(s.first_observed_artists)}</strong>first
                recorded artists in this period
              </span>
              <span>
                <strong>{number(s.longest_observed_streak)}</strong>days in the
                longest observed streak
              </span>
            </div>
            {s.estimated_events > 0 && (
              <p className="notice">
                {number(s.estimated_events)} provisional events have track
                lengths totaling {hours(s.estimated_ms)} hours. Actual listening
                duration is unknown and excluded from measured time.
              </p>
            )}
            <Suspense fallback={<p role="status">Loading listening trend…</p>}>
              <ListeningTrend daily={report.daily} />
            </Suspense>
          </>
        )}
      </details>
      {detail && (
        <Suspense fallback={<p role="status">Loading listening details…</p>}>
          <EntityDetails
            kind={detail.kind}
            item={detail.item}
            query={query}
            timezone={report.filters.timezone}
            close={() => setDetail(null)}
          />
        </Suspense>
      )}
    </div>
  );
}

function DailyRhythm({ report }: { report: DashboardReport }) {
  const rows = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    count: report.hours.find((row) => row.hour === hour)?.count || 0,
  }));
  const peak = rows.reduce(
    (best, row) => (row.count > best.count ? row : best),
    rows[0],
  );
  const [hour, setHour] = useState(peak.hour);
  const selected = rows[hour];
  const maximum = Math.max(1, ...rows.map((row) => row.count));
  return (
    <section className="rhythm-stage panel">
      <div className="section-heading">
        <div>
          <span className="eyebrow">WHEN YOU LISTEN</span>
          <h2>Your daily rhythm</h2>
        </div>
        <span className="badge">By hour</span>
      </div>
      <div className="rhythm-highlight" aria-live="polite">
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
            aria-label={`${String(row.hour).padStart(2, '0')}:00 · ${number(row.count)} recorded events`}
            aria-pressed={row.hour === hour}
            onClick={() => setHour(row.hour)}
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
        Select an hour · All selected days combined
        <br />
        {report.filters.timezone}
      </p>
    </section>
  );
}
