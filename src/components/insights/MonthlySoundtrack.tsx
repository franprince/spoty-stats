import type { ListeningInsights } from '../../shared/insights';
import { number } from '../../api';
import type { EntityName } from './types';
import { useState } from 'react';
import { percent } from './format';
import { SoundtrackStudio } from '../SoundtrackStudio';

export function MonthlySoundtrack({
  recordedMonths,
  timezone,
  revision,
  name,
}: {
  recordedMonths: ListeningInsights['months'];
  timezone: string;
  revision: number;
  name: EntityName;
}) {
  const [selectedYear, setSelectedYear] = useState('');
  const years = [
    ...new Set(recordedMonths.map((month) => month.month.slice(0, 4))),
  ].reverse();
  const year = years.includes(selectedYear) ? selectedYear : years[0] || '';
  const months = recordedMonths.filter((month) => month.month.startsWith(year));
  const maxMonth = Math.max(1, ...months.map((month) => month.count));

  return (
    <section className="panel">
      <div className="section-heading">
        <div>
          <h2>Your changing soundtrack</h2>
          <p>
            Monthly artist leaders and the balance between first appearances and
            familiar returns. Boundary months may be partial.
          </p>
        </div>
        <label className="insight-year">
          Year
          <select
            aria-label="Insights year"
            value={year}
            onChange={(event) => setSelectedYear(event.target.value)}
          >
            {years.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
      </div>
      <SoundtrackStudio timezone={timezone} revision={revision} />
      <div className="insight-legend">
        <span>
          <i className="discovery-swatch" />
          First archive appearance
        </span>
        <span>
          <i className="return-swatch" />
          Previously recorded identity
        </span>
      </div>
      <div className="month-list">
        {months.map((month) => (
          <article className="insight-month" key={month.month}>
            <strong>{month.month}</strong>
            <div>
              <div
                className="month-bar"
                role="img"
                aria-label={`${month.month}: ${month.first_observed_tracks} first appearances, ${month.count - month.first_observed_tracks} returning events`}
                style={{
                  width: `${Math.max(2, (month.count / maxMonth) * 100)}%`,
                }}
              >
                <span
                  style={{
                    width: `${(month.first_observed_tracks / month.count) * 100}%`,
                  }}
                />
              </div>
              <span className="subtext">
                {number(month.count)} events ·{' '}
                {number(month.first_observed_tracks)} new track identities ·{' '}
                {number(month.first_observed_artists)} new artists
              </span>
            </div>
            <div className="month-leader">
              {month.leader ? (
                <>
                  {name(month.leader.entity)}
                  <span className="subtext">
                    {number(month.leader.count)} events ·{' '}
                    {percent(month.leader.count, month.count)} of the month
                  </span>
                </>
              ) : (
                <span className="subtext">Artist unknown</span>
              )}
            </div>
          </article>
        ))}
      </div>
      {!months.length && (
        <p className="insight-empty">No recorded months in this selection.</p>
      )}
      <p className="muted">
        “New” means first in this archive, not first ever heard. A first event
        excluded by your duration filter does not become a new discovery later.
        Months without records are omitted.
      </p>
    </section>
  );
}
