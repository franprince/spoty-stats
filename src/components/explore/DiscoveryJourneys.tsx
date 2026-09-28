import { QueryFeedback } from '../QueryFeedback';
import { identityColor } from '../motion/identityColor';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, number } from '../../api';
import type { Journey } from '../../shared/explore';
import { measured } from './format';

import { useStoryPlayback } from '../motion/useStoryPlayback';
import { StoryControls } from '../motion/StoryControls';
import { calendarJourney } from '../motion/journey';

type Journeys = {
  choices: { key: string; name: string; events: number }[];
  journey: Journey | null;
};

export function DiscoveryJourneys({
  active,
  query,
}: {
  active: boolean;
  query: string;
}) {
  const [journeyKey, setJourneyKey] = useState('');
  const [journeySearch, setJourneySearch] = useState('');
  const journeyQuery = new URLSearchParams(query);
  if (journeyKey) journeyQuery.set('key', journeyKey);
  if (journeySearch) journeyQuery.set('search', journeySearch);
  const journeys = useQuery({
    queryKey: ['explore-journeys', journeyQuery.toString()],
    queryFn: () => api<Journeys>('/api/explore/journeys?' + journeyQuery),
    enabled: active,
  });
  const journey = journeys.data?.journey;
  const months = useMemo(
    () => calendarJourney(journey?.months ?? []),
    [journey],
  );
  const maximum = Math.max(1, ...months.map((month) => month.events));
  const { attachRef, ...playback } = useStoryPlayback({
    count: months.length,
    datasetKey:
      journeyQuery.toString() + ':' + journey?.key + ':' + months[0]?.month,
    preservePositionOnResize: true,
    active,
  });
  const selected = months[playback.index];
  if (!active) return null;
  return (
    <>
      <QueryFeedback
        query={journeys}
        label="Reading your archive…"
        layout="chart"
      />
      <section ref={attachRef} className="panel explore-panel">
        <h2>Discovery journeys</h2>
        <p>
          Follow an artist from first counted appearance through active months
          and returns after at least 30 days without another counted event. This
          uses full history for the selected content type, independent of
          dashboard dates and minimum duration.
        </p>
        <label>
          Find an artist{' '}
          <input
            value={journeySearch}
            onChange={(event) => {
              setJourneySearch(event.target.value);
              setJourneyKey('');
            }}
            placeholder="Search recorded artists"
          />
        </label>
        {!!journeys.data?.choices.length && (
          <label>
            Artist{' '}
            <select
              value={journeys.data.journey?.key ?? ''}
              onChange={(event) => setJourneyKey(event.target.value)}
            >
              {journeys.data.choices.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.name} · {number(item.events)}
                </option>
              ))}
            </select>
          </label>
        )}
        {journeys.data && !journeys.data.journey && (
          <p>No artists in this selection.</p>
        )}
        {journeys.data?.journey && (
          <>
            <div className="explore-summary">
              <article>
                <strong>{journeys.data.journey.first_day}</strong>
                <span>First recorded</span>
              </article>
              <article>
                <strong>{journeys.data.journey.last_day}</strong>
                <span>Last recorded</span>
              </article>
              <article>
                <strong>{number(journeys.data.journey.events)}</strong>
                <span>
                  Events · {measured(journeys.data.journey.measured_ms)}
                </span>
              </article>
            </div>
            <h3>{journey?.name} · recorded monthly events</h3>
            <svg
              className="journey-story"
              viewBox="0 0 720 180"
              role="img"
              aria-label="Monthly recorded events, including months with no recorded artist events"
            >
              {months.map((month, index) => (
                <rect
                  key={month.month}
                  style={{ fill: identityColor(journey?.key ?? '') }}
                  x={(index * 720) / months.length}
                  y={150 - (month.events / maximum) * 140}
                  width={Math.max(0.5, 720 / months.length - 1)}
                  height={(month.events / maximum) * 140}
                >
                  <title>
                    {month.month}: {month.events} events
                  </title>
                </rect>
              ))}
              <line
                x1={
                  ((playback.progress * Math.max(0, months.length - 1) + 0.5) *
                    720) /
                  Math.max(1, months.length)
                }
                x2={
                  ((playback.progress * Math.max(0, months.length - 1) + 0.5) *
                    720) /
                  Math.max(1, months.length)
                }
                y1="0"
                y2="155"
              />
              <text x="0" y="177">
                {months[0]?.month}
              </text>
              <text x="720" y="177" textAnchor="end">
                {months.at(-1)?.month}
              </text>
            </svg>
            <StoryControls
              playback={playback}
              label="Month"
              valueLabel={selected?.month}
            />
            <p>
              {selected?.month}: {number(selected?.events ?? 0)} recorded
              events.
              {selected?.events === 0 &&
                ' No artist events recorded; archive completeness unknown.'}
              {selected?.month === journey?.first_day.slice(0, 7) &&
                ` First recorded event: ${journey.first_day}.`}
              {selected?.events === maximum &&
                ` Strongest recorded month (${maximum} events; ties possible).`}
              {journey?.returns
                .filter((item) => item.day.startsWith(selected?.month ?? '!'))
                .map(
                  (item) =>
                    ` Return on ${item.day}, ${item.days_away} days since the previous recorded event.`,
                )
                .join('')}
            </p>
            <h3>Recorded months</h3>
            <div className="journey-months">
              {months.map((item) => (
                <div
                  key={item.month}
                  className={
                    selected?.month === item.month
                      ? 'story-selected'
                      : undefined
                  }
                >
                  <span>{item.month}</span>
                  <meter min={0} max={maximum} value={item.events}>
                    {item.events}
                  </meter>
                  <strong>{number(item.events)}</strong>
                  {item.events === 0 && (
                    <small>
                      No artist events recorded; archive completeness unknown
                    </small>
                  )}
                </div>
              ))}
            </div>
            <h3>Returns</h3>
            {journeys.data.journey.returns.length ? (
              <ul>
                {journeys.data.journey.returns.map((item) => (
                  <li key={item.day}>
                    {item.day} · {number(item.days_away)} days since the
                    previous recorded event
                  </li>
                ))}
              </ul>
            ) : (
              <p>No 30-day return in the recorded history.</p>
            )}
          </>
        )}
      </section>
    </>
  );
}
