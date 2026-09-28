import { QueryFeedback } from '../QueryFeedback';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays } from 'lucide-react';
import { api } from '../../api';
import type { DashboardReport } from '../../shared/types';
import { sentence, yearOf } from './format';

type Coverage = {
  year: number;
  first: string | null;
  last: string | null;
  days: { day: string; total: number; sources: Record<string, number> }[];
};

export function CoverageCalendar({
  active,
  report,
}: {
  active: boolean;
  report: DashboardReport;
}) {
  const archiveYear = yearOf(report.coverage.last);
  const [year, setYear] = useState(archiveYear);
  const [selectedDay, setSelectedDay] = useState('');
  const coverageQuery = new URLSearchParams({
    timezone: report.filters.timezone,
    year: String(year),
  });
  const coverage = useQuery({
    queryKey: ['explore-coverage', coverageQuery.toString()],
    queryFn: () => api<Coverage>('/api/explore/coverage?' + coverageQuery),
    enabled: active,
  });
  const coverageDays = new Map(
    coverage.data?.days.map((item) => [item.day, item]) ?? [],
  );
  const dayDetails = coverageDays.get(selectedDay);
  const activeDays = coverage.data?.days.length ?? 0;
  const retainedRecords =
    coverage.data?.days.reduce((sum, day) => sum + day.total, 0) ?? 0;
  if (!active) return null;
  return (
    <>
      <QueryFeedback
        query={coverage}
        label="Reading your archive…"
        layout="chart"
      />
      <section className="panel explore-panel explore-coverage">
        <header className="explore-panel-heading explore-heading-action">
          <div>
            <span className="explore-kicker">04 / THE RECORDED DAYS</span>
            <h2>A year, day by day.</h2>
            <p>
              Each colored day has a retained effective record. An uncolored day
              means no record here; it does not prove you did not listen.
            </p>
          </div>
          <CalendarDays size={38} aria-hidden="true" />
        </header>
        <label>
          Year{' '}
          <select
            value={year}
            onChange={(event) => {
              setYear(Number(event.target.value));
              setSelectedDay('');
            }}
          >
            {Array.from(
              {
                length: Math.max(
                  1,
                  archiveYear - yearOf(report.coverage.first) + 1,
                ),
              },
              (_, index) => archiveYear - index,
            ).map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        {coverage.data && (
          <>
            <div className="explore-coverage-summary">
              <span>
                <strong>{sentence(activeDays, 'active day')}</strong> in {year}
              </span>
              <span>
                <strong>{sentence(retainedRecords, 'record')}</strong> retained
              </span>
              <div
                className="explore-coverage-legend"
                aria-label="Daily record intensity"
              >
                <span>Fewer</span>
                {[1, 2, 3, 4].map((level) => (
                  <i key={level} className={`level-${level}`} />
                ))}
                <span>More</span>
              </div>
            </div>
            <div className="coverage-months">
              {Array.from({ length: 12 }, (_, month) => {
                const days = new Date(
                  Date.UTC(year, month + 1, 0),
                ).getUTCDate();
                const prefix = `${year}-${String(month + 1).padStart(2, '0')}`;
                return (
                  <div className="coverage-month" key={month}>
                    <h3>
                      {new Intl.DateTimeFormat(undefined, {
                        month: 'long',
                        timeZone: 'UTC',
                      }).format(new Date(Date.UTC(year, month, 1)))}
                    </h3>
                    <div className="coverage-days">
                      {Array.from({ length: days }, (_, index) => {
                        const day = `${prefix}-${String(index + 1).padStart(2, '0')}`;
                        const count = coverageDays.get(day)?.total ?? 0;
                        const level =
                          count === 0
                            ? 0
                            : count === 1
                              ? 1
                              : count < 4
                                ? 2
                                : count < 8
                                  ? 3
                                  : 4;
                        return (
                          <button
                            key={day}
                            className={count ? `recorded level-${level}` : ''}
                            aria-pressed={selectedDay === day}
                            aria-label={`${day}: ${sentence(count, 'record')}`}
                            title={`${day}: ${sentence(count, 'record')}`}
                            onClick={() => setSelectedDay(day)}
                          >
                            {index + 1}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
        {coverage.data && selectedDay && (
          <p className="coverage-selection">
            <span className="explore-card-label">SELECTED DAY</span>
            <strong>{selectedDay}</strong>:{' '}
            {dayDetails
              ? `${sentence(dayDetails.total, 'record')} (${Object.entries(
                  dayDetails.sources,
                )
                  .filter(([, count]) => count)
                  .map(([source, count]) => `${source} ${count}`)
                  .join(', ')})`
              : 'No recorded effective events'}
          </p>
        )}
      </section>
    </>
  );
}
