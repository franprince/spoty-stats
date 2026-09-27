import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, number } from '../../api';
import type { Report } from '../../shared/types';
import type { EraSummary } from '../../shared/explore';
import { date, measured, sentence, yearOf } from './format';

export function CompareEras({
  active,
  report,
  query,
}: {
  active: boolean;
  report: Report;
  query: string;
}) {
  const archiveYear = yearOf(report.coverage.last);
  const last = date(report.coverage.last);
  const [periods, setPeriods] = useState({
    earlier_from: `${archiveYear - 1}-01-01`,
    earlier_to: `${archiveYear - 1}-12-31`,
    later_from: `${archiveYear}-01-01`,
    later_to: last || `${archiveYear}-12-31`,
  });
  const compareQuery = new URLSearchParams(query);
  for (const [key, value] of Object.entries(periods))
    compareQuery.set(key, value);
  const validPeriods =
    Object.entries(periods).every(([, value]) =>
      /^\d{4}-\d{2}-\d{2}$/.test(value),
    ) &&
    periods.earlier_from <= periods.earlier_to &&
    periods.later_from <= periods.later_to;
  const comparison = useQuery({
    queryKey: ['explore-compare', compareQuery.toString()],
    queryFn: () => api<EraSummary>('/api/explore/compare?' + compareQuery),
    enabled: active && validPeriods,
  });
  if (!active) return null;
  return (
    <>
      {comparison.error && (
        <p className="error" role="alert">
          {comparison.error.message}
        </p>
      )}
      {comparison.isPending && validPeriods && (
        <p role="status">Reading your archive…</p>
      )}
      <section className="panel explore-panel">
        <h2>Compare two eras</h2>
        <p>
          Choose inclusive local dates. Counts follow your content and duration
          filters; measured hours include only source supplied listening time.
        </p>
        <div className="explore-periods">
          {(['earlier', 'later'] as const).map((which) => (
            <fieldset key={which}>
              <legend>
                {which === 'earlier' ? 'Earlier era' : 'Later era'}
              </legend>
              <label>
                From{' '}
                <input
                  type="date"
                  value={periods[`${which}_from`]}
                  onChange={(event) =>
                    setPeriods({
                      ...periods,
                      [`${which}_from`]: event.target.value,
                    })
                  }
                />
              </label>
              <label>
                Through{' '}
                <input
                  type="date"
                  value={periods[`${which}_to`]}
                  onChange={(event) =>
                    setPeriods({
                      ...periods,
                      [`${which}_to`]: event.target.value,
                    })
                  }
                />
              </label>
            </fieldset>
          ))}
        </div>
        {!validPeriods && (
          <p role="alert">Choose valid start and end dates for both eras.</p>
        )}
        {comparison.data && (
          <>
            <div className="explore-summary">
              {[comparison.data.earlier, comparison.data.later].map((era) => (
                <article key={era.from}>
                  <strong>
                    {era.from} to {era.to}
                  </strong>
                  <span>
                    {sentence(era.events, 'event')} ·{' '}
                    {measured(era.measured_ms)}
                  </span>
                  <small>
                    {sentence(era.measured_events, 'event')} with measured time
                    · {sentence(era.active_days, 'recorded day')}
                  </small>
                </article>
              ))}
            </div>
            <h3>Artists that changed most</h3>
            {comparison.data.leaders.length ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Artist</th>
                      <th>Earlier</th>
                      <th>Later</th>
                      <th>Change</th>
                      <th>Rank</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparison.data.leaders.map((item) => (
                      <tr key={item.key}>
                        <td>{item.name}</td>
                        <td>{number(item.earlier)}</td>
                        <td>{number(item.later)}</td>
                        <td>
                          {item.change > 0 ? '+' : ''}
                          {number(item.change)}
                        </td>
                        <td>
                          {item.earlier_rank ?? '—'} → {item.later_rank ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>No recorded events in either era.</p>
            )}
          </>
        )}
      </section>
    </>
  );
}
