import type { ListeningInsights } from '../../shared/insights';
import { number } from '../../api';
import type { ReactNode } from 'react';
import { decimal, percent } from './format';

function Metric({
  label,
  value,
  children,
}: {
  label: string;
  value: string;
  children: ReactNode;
}) {
  return (
    <article className="metric">
      <span>{label}</span>
      <strong>{value}</strong>
      <p>{children}</p>
    </article>
  );
}

export function InsightMetrics({
  totals,
}: {
  totals: ListeningInsights['totals'];
}) {
  return (
    <div className="metric-grid insights-metrics">
      <Metric
        label="On repeat"
        value={percent(totals.repeat_events, totals.events)}
      >
        {number(totals.repeat_events)} events beyond the first of each track
        identity in this selection.
      </Metric>
      <Metric
        label="Your inner circle"
        value={percent(
          totals.top_five_artist_events,
          totals.known_artist_events,
        )}
      >
        Top 5 artists’ share of {number(totals.known_artist_events)} events with
        identified credits.
      </Metric>
      <Metric
        label="One-time encounters"
        value={number(totals.single_play_tracks)}
      >
        Of {number(totals.unique_tracks)} track identities, these appear exactly
        once in this selection.
      </Metric>
      <Metric
        label="First appearances"
        value={number(totals.first_observed_tracks)}
      >
        Track identities whose very first archive event is in this selection.
      </Metric>
      <Metric
        label="A typical recorded event"
        value={
          totals.average_measured_ms === null
            ? 'Unknown'
            : `${decimal(totals.average_measured_ms / 60000)} min`
        }
      >
        Mean actual time across {number(totals.measured_events)} measured
        events, including zeros.
      </Metric>
      <Metric
        label="Your daily pace"
        value={
          totals.events_per_active_day === null
            ? 'Unknown'
            : decimal(totals.events_per_active_day)
        }
      >
        Events per active recorded day. Days without records are excluded.
      </Metric>
      <Metric
        label="After-midnight share"
        value={percent(totals.night_events, totals.events)}
      >
        {number(totals.night_events)} events timestamped from 00:00 through
        05:59 locally.
      </Metric>
      <Metric
        label="Your busiest recorded day"
        value={
          totals.busiest_day ? number(totals.busiest_day.count) : 'Unknown'
        }
      >
        {totals.busiest_day
          ? `Events on ${totals.busiest_day.day}, in your selected timezone.`
          : 'No days in this selection.'}
      </Metric>
    </div>
  );
}
