import type { ListeningInsights } from '../../shared/insights';
import { number } from '../../api';
import type { EntityName } from './types';
import { ArrowLeftRight } from 'lucide-react';
import { percent } from './format';

export function ArtistConnections({
  connections,
  connected_transitions,
  name,
}: Pick<ListeningInsights, 'connections' | 'connected_transitions'> & {
  name: EntityName;
}) {
  return (
    <section className="ui-panel">
      <div className="ui-panel-heading is-section">
        <div>
          <h2>Artists that travel together</h2>
          <p>
            Different artists in consecutive archive events, no more than 30
            minutes apart. Both directions count toward a pairing.
          </p>
        </div>
        <ArrowLeftRight size={24} className="accent" aria-hidden="true" />
      </div>
      {connections.length ? (
        <div className="connection-grid">
          {connections.map((pair) => (
            <article
              className="connection-card"
              key={JSON.stringify([
                pair.left.content_type,
                pair.left.key,
                pair.right.key,
              ])}
            >
              <div className="connection-names">
                {name(pair.left)}
                <ArrowLeftRight size={16} aria-hidden="true" />
                {name(pair.right)}
              </div>
              <div className="insight-bar" aria-hidden="true">
                <span
                  style={{
                    width: `${(pair.count / connections[0].count) * 100}%`,
                  }}
                />
              </div>
              <p>
                <strong>{number(pair.count)} transitions</strong> ·{' '}
                {number(pair.days)} recorded days
              </p>
              <span className="ui-table-subtext">
                {percent(pair.count, connected_transitions)} of{' '}
                {number(connected_transitions)} eligible artist transitions
              </span>
            </article>
          ))}
        </div>
      ) : (
        <p className="insight-empty">
          Pairings need consecutive events by different identified artists
          within 30 minutes.
        </p>
      )}
      <p className="ui-muted">
        These are listening-order connections, not musical similarity.
        Filtered-out events break connections. Equal timestamps, mixed content
        types and differing timestamp conventions cannot establish a connection.
        Up to 12 pairings shown.
      </p>
    </section>
  );
}
