import type { ListeningInsights } from '../../shared/insights';
import { number } from '../../api';
import type { EntityName } from './types';
import { Moon } from 'lucide-react';
import { percent } from './format';

export function Dayparts({
  dayparts,
  totals,
  name,
}: Pick<ListeningInsights, 'dayparts' | 'totals'> & { name: EntityName }) {
  return (
    <section className="ui-panel">
      <h2>A different soundtrack for every hour</h2>
      <p>Top three credited artists in each six-hour slice of your day.</p>
      <div className="week-grid daypart-grid">
        {dayparts.map((part, index) => (
          <article className="week" key={part.name}>
            <span>
              {part.hours}{' '}
              {index === 0 && <Moon size={12} aria-hidden="true" />}
            </span>
            <h3>{part.name}</h3>
            <p>
              {number(part.count)} events · {percent(part.count, totals.events)}
            </p>
            {part.artists.length ? (
              <ol className="daypart-artists">
                {part.artists.map((artist) => (
                  <li
                    key={`${artist.entity.content_type}:${artist.entity.key}`}
                  >
                    {name(artist.entity)}
                    <span className="ui-table-subtext">
                      {number(artist.count)} events
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p>No identified artists in this daypart.</p>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
