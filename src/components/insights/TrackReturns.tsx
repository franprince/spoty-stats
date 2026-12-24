import type { ListeningInsights } from '../../shared/insights';
import { createFormatterCache } from '../../shared/intl-cache';
import { isPlainLeftClick, locationSearch } from '../../navigation';
import { number } from '../../api';
import type { EntityName } from './types';

const localTimeFormat = createFormatterCache(
  (timeZone: string) =>
    new Intl.DateTimeFormat(undefined, {
      timeZone,
      dateStyle: 'medium',
      timeStyle: 'short',
    }),
);

export function TrackReturns({
  repeat_runs,
  rediscoveries,
  timezone,
  name,
  rediscoveryHref,
  onOpenRediscovery,
}: Pick<ListeningInsights, 'repeat_runs' | 'rediscoveries'> & {
  timezone: string;
  name: EntityName;
  rediscoveryHref?: string;
  onOpenRediscovery?: () => void;
}) {
  const localTime = (value: string) =>
    localTimeFormat.get(timezone).format(new Date(value));
  return (
    <div className="two-columns">
      <section className="ui-panel">
        <h2>Couldn’t play it just once</h2>
        <p>
          Your longest consecutive runs of the same track identity, with at most
          30 minutes between ordered timestamps.
        </p>
        {repeat_runs.length ? (
          <ol className="insight-list">
            {repeat_runs.map((run) => (
              <li key={`${run.entity.key}:${run.start}`}>
                <div>
                  <h3>{name(run.entity, 'track')}</h3>
                  <p>{run.entity.artist}</p>
                  <span className="ui-table-subtext">
                    {localTime(run.start)} → {localTime(run.end)}
                  </span>
                </div>
                <strong className="insight-value">
                  {run.count}
                  <small>in a row</small>
                </strong>
              </li>
            ))}
          </ol>
        ) : (
          <p className="insight-empty">
            No consecutive repeat runs in this selection.
          </p>
        )}
      </section>
      <section className="ui-panel">
        <h2>Back after a long time</h2>
        <p>
          Returns after at least 30 elapsed days without another archive event
          for that track. Earlier history is included in the lookback.
        </p>
        {rediscoveries.length ? (
          <ol className="insight-list">
            {rediscoveries.map((item, index) => (
              <li key={`${item.entity.key}:${item.returned}:${index}`}>
                <div>
                  <h3>{name(item.entity, 'track')}</h3>
                  <p>{item.entity.artist}</p>
                  <span className="ui-table-subtext">
                    {item.previous} → {item.returned}
                  </span>
                </div>
                <strong className="insight-value">
                  {number(item.gap_days)}
                  <small>days apart</small>
                </strong>
              </li>
            ))}
          </ol>
        ) : (
          <p className="insight-empty">
            No returns after a gap of 30 days in this selection.
          </p>
        )}
        <p className="ui-muted">
          A gap in records is not proof you stopped listening. Dates use your
          selected timezone; gap lengths use elapsed 24-hour days.{' '}
          <a
            className="insights-inline-link"
            href={
              rediscoveryHref ??
              locationSearch({ tab: 'explore', section: 'rediscovery' })
            }
            onClick={(event) => {
              if (!onOpenRediscovery || !isPlainLeftClick(event.nativeEvent))
                return;
              event.preventDefault();
              onOpenRediscovery();
            }}
          >
            Browse returning favorites in Rediscovery →
          </a>
        </p>
      </section>
    </div>
  );
}
