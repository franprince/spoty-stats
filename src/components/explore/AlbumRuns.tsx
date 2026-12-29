import { Disc3 } from 'lucide-react';
import { number } from '../../api';
import type { AlbumRunSummary } from '../../shared/explore';
import { Artwork } from '../Artwork';
import { ActivityDayLink } from '../ui';
import { sentence } from './format';
import type { SessionName } from './Sessions';

export function AlbumRuns({
  data,
  gapMinutes,
  name,
  onOpenActivityDay,
}: {
  data: AlbumRunSummary;
  gapMinutes: number;
  name: SessionName;
  onOpenActivityDay?: (day: string) => void;
}) {
  const minimum = data.minimum_tracks;
  const unnamed = data.music_events - data.album_events;
  const covers = data.top.filter(
    (item) => item.catalog?.image || item.album_artwork?.image,
  ).length;
  const busiest = Math.max(1, ...data.years.map((item) => item.runs));
  return (
    <section
      className="ui-panel is-tool explore-album-runs"
      aria-labelledby="album-runs-title"
    >
      <header className="ui-panel-tool-head is-action">
        <div>
          <span className="ui-kicker is-accent">ONE ALBUM AT A TIME</span>
          <h2 id="album-runs-title">
            Album runs ({minimum}+ different songs in a row)
          </h2>
          <p>
            The times you played at least {minimum} different songs from one
            album back to back. This reads recorded album names only, so it
            cannot tell whether you heard a whole album, and a shuffled album
            counts too.
          </p>
        </div>
        <Disc3 size={38} aria-hidden="true" />
      </header>
      <div className="explore-reference">
        <span>
          <strong>
            {number(data.album_events)} of{' '}
            {sentence(data.music_events, 'counted music event')}
          </strong>{' '}
          {data.music_events === 1 ? 'has' : 'have'} a recorded album name.
          {unnamed > 0 && ' The rest cannot form runs.'}
        </span>
      </div>
      {!data.runs ? (
        <div className="ui-empty is-inset">
          <Disc3 size={30} aria-hidden="true" />
          <h3>
            {!data.music_events
              ? 'No counted music events in this selection.'
              : !data.album_events
                ? 'No recorded album names in this selection.'
                : 'No album runs in this selection.'}
          </h3>
          <p>
            {data.music_events > 0 && !data.album_events
              ? 'Standard exports do not include album names, so album runs cannot be counted from them.'
              : `An album run needs ${minimum} different songs from one album in a row.`}
          </p>
        </div>
      ) : (
        <>
          <div className="ui-summary-grid session-summary">
            <article>
              <span className="ui-kicker is-accent">ALBUM RUNS</span>
              <strong>{number(data.runs)}</strong>
              <small>
                across {sentence(data.albums, 'album')} with a recorded name
              </small>
            </article>
          </div>

          <div className="explore-list-heading">
            <div>
              <span className="ui-kicker is-accent">MOST RUNS</span>
              <h3>Albums you ran through most</h3>
            </div>
            <span>
              {data.albums > data.top.length
                ? `Top ${data.top.length} of ${number(data.albums)} albums`
                : sentence(data.albums, 'album')}
            </span>
          </div>
          <ol className="album-run-grid" aria-label="Albums by album runs">
            {data.top.map((item) => (
              <li key={item.key}>
                <Artwork
                  item={item.catalog}
                  fallbackImage={item.album_artwork?.image}
                  name={item.name}
                />
                <div>
                  <h4>
                    {name(
                      {
                        key: item.key,
                        name: item.name,
                        artist: item.artist,
                        uri: null,
                        content_type: 'music',
                      },
                      'album',
                    )}
                  </h4>
                  <p>
                    {name(
                      {
                        key: item.artist_key,
                        name: item.artist_name,
                        artist: item.artist_name,
                        uri: null,
                        content_type: 'music',
                      },
                      'artist',
                    )}
                  </p>
                  <p>
                    <strong>{sentence(item.runs, 'run')}</strong> · longest{' '}
                    {number(item.longest_run_tracks)} different songs
                  </p>
                  <div className="album-run-meta">
                    <small>Last run {item.last_day}</small>
                    <ActivityDayLink
                      day={item.last_day}
                      onOpenActivityDay={onOpenActivityDay}
                      ariaLabel={`View ${item.last_day} in Activity`}
                      className="album-run-activity-link"
                    />
                  </div>
                </div>
              </li>
            ))}
          </ol>

          <div className="explore-list-heading">
            <div>
              <span className="ui-kicker is-accent">YEAR BY YEAR</span>
              <h3>Album runs per year</h3>
            </div>
            <span>By the local day a run started</span>
          </div>
          <ul className="session-lengths album-run-years">
            {data.years.map((item) => (
              <li key={item.year}>
                <div>
                  <span>{item.year}</span>
                  {item.album_events || item.runs ? (
                    <strong>{sentence(item.runs, 'run')}</strong>
                  ) : (
                    <small>No album names recorded</small>
                  )}
                </div>
                <span className="ui-meter" aria-hidden="true">
                  <span
                    style={{
                      width: `${item.runs ? Math.max(3, (item.runs / busiest) * 100) : 0}%`,
                    }}
                  />
                </span>
              </li>
            ))}
          </ul>
          <p className="explore-footnote">
            Saved cover art is shown for {number(covers)} of{' '}
            {sentence(data.top.length, 'listed album')}. Counts never depend on
            it. Select an album or artist for its details.
          </p>
        </>
      )}
      <details className="session-method">
        <summary>How album runs are counted</summary>
        <p>
          An album run is {minimum} or more counted music events in a row that
          share a recorded album name and credited artist, after your artist
          groups, and cover at least {minimum} different songs. Playing a song
          again does not add to the count and does not end the run.
        </p>
        <p>
          Each event must follow the previous counted one within the{' '}
          {gapMinutes}-minute rule of estimated sessions, so a session boundary
          ends a run. So does a song from another album and a song without a
          recorded album name. An event your filters or exclusions leave out is
          not seen, so by itself it does not end a run.
        </p>
        <p>
          Events that share a timestamp have no known order. When all of them
          are from the same album the run continues; when they are not, the run
          ends there and none of them starts a new one.
        </p>
        <p>
          Only recorded album names are compared. Catalog track counts are never
          used, so a run is not a complete listen: it may cover part of an
          album, in any order, including shuffled play. Events without a
          recorded album name, such as those from standard exports, cannot form
          runs. A run belongs to the local day it started.
        </p>
      </details>
    </section>
  );
}
