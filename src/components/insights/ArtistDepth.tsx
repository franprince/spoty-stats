import type { ListeningInsights } from '../../shared/insights';
import { number } from '../../api';
import type { EntityName } from './types';
import { percent } from './format';

export function ArtistDepth({
  artist_depth,
  name,
}: Pick<ListeningInsights, 'artist_depth'> & { name: EntityName }) {
  return (
    <section className="ui-panel">
      <h2>How deep you go</h2>
      <p>
        Artists ranked by distinct track identities explored, with at least five
        events. Their signature track shows whether one favorite dominates.
      </p>
      {artist_depth.length ? (
        <div className="ui-table-scroll is-stacked">
          <table className="ui-table-stacked ui-table-stacked-list is-stacked">
            <thead>
              <tr>
                <th>Artist</th>
                <th>Tracks explored</th>
                <th>Recorded months</th>
                <th>Signature track</th>
              </tr>
            </thead>
            <tbody>
              {artist_depth.map((artist) => (
                <tr key={`${artist.entity.content_type}:${artist.entity.key}`}>
                  <td data-label="Artist">
                    {name(artist.entity)}
                    <span className="ui-table-subtext">
                      {number(artist.count)} events
                    </span>
                  </td>
                  <td data-label="Tracks explored">
                    <strong>{number(artist.unique_tracks)}</strong>
                  </td>
                  <td data-label="Recorded months">
                    {number(artist.active_months)}
                  </td>
                  <td data-label="Signature track">
                    {name(artist.top_track, 'track')}
                    <span className="ui-table-subtext">
                      {percent(artist.top_track_count, artist.count)} of this
                      artist’s events · {number(artist.top_track_count)} events
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="insight-empty">
          Artist depth needs at least five events for an identified artist.
        </p>
      )}
    </section>
  );
}
