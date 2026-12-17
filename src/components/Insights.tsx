import { useState } from 'react';
import type { HabitsReport, CatalogKind } from '../shared/types';
import type { InsightEntity } from '../shared/insights';
import { EntityDetailsDialog } from './EntityDetailsDialog';
import { PatternLab } from './PatternLab';
import { InsightMetrics } from './insights/InsightMetrics';
import { WeeklyPulse } from './insights/WeeklyPulse';
import { Dayparts } from './insights/Dayparts';
import { ArtistConnections } from './insights/ArtistConnections';
import { ArtistDepth } from './insights/ArtistDepth';
import { TrackReturns } from './insights/TrackReturns';
import { MonthlySoundtrack } from './insights/MonthlySoundtrack';
import './insights/insights.css';

export function Insights({
  report,
  query,
}: {
  report: Pick<HabitsReport, 'insights' | 'filters'>;
  query: string;
}) {
  const { insights: data } = report;
  const [selected, setSelected] = useState<{
    entity: InsightEntity;
    kind: CatalogKind;
  } | null>(null);
  const detailQuery = new URLSearchParams(query);
  if (selected) detailQuery.set('content', selected.entity.content_type);
  const name = (entity: InsightEntity, kind: CatalogKind = 'artist') => (
    <button
      className="name-button"
      onClick={() => setSelected({ entity, kind })}
    >
      {entity.name}
    </button>
  );

  return (
    <>
      <nav className="section-index" aria-label="Insights sections">
        <a href="#insights-patterns">Patterns</a>
        <a href="#insights-rhythm">Rhythms</a>
        <a href="#insights-connections">Connections</a>
        <a href="#insights-returns">Returns</a>
        <a href="#insights-evolution">Evolution</a>
      </nav>
      <InsightMetrics totals={data.totals} />

      <section id="insights-patterns" className="insight-section">
        <PatternLab data={data.patterns} name={name} />
      </section>

      <section id="insights-rhythm" className="insight-section">
        <WeeklyPulse
          heatmap={data.heatmap}
          events={data.totals.events}
          timezone={report.filters.timezone}
          name={name}
        />

        <Dayparts dayparts={data.dayparts} totals={data.totals} name={name} />
      </section>

      <section id="insights-connections" className="insight-section">
        <ArtistConnections
          connections={data.connections}
          connected_transitions={data.connected_transitions}
          name={name}
        />
      </section>

      <section id="insights-returns" className="insight-section">
        <TrackReturns
          repeat_runs={data.repeat_runs}
          rediscoveries={data.rediscoveries}
          timezone={report.filters.timezone}
          name={name}
        />
      </section>

      <section id="insights-evolution" className="insight-section">
        <MonthlySoundtrack recordedMonths={data.months} name={name} />

        <ArtistDepth artist_depth={data.artist_depth} name={name} />
      </section>
      <details className="panel insights-methods">
        <summary>How to read these patterns</summary>
        <p>
          All patterns use your selected dates, content, duration filter and
          timezone. An event can be partial or zero-duration. Unknown listening
          time is excluded from measured averages, and catalog length is never
          substituted.
        </p>
        <p>
          Artists mean source-credited names (show or book credits for other
          content). Unidentified artists are excluded from artist insights.
          Track identities use the recorded URI, or credited names when no URI
          exists; episodes and chapters follow the same identity rules.
          Different editions can remain separate.
        </p>
        <p>
          Events are grouped by source timestamp. These patterns do not
          reconstruct continuous listening sessions. Runs and pairings require
          both events inside the selection; returns use the complete earlier
          archive. Missing records can affect every pattern. Longest runs and
          returns show up to eight results; artist depth shows up to twelve.
        </p>
      </details>
      <EntityDetailsDialog
        detail={
          selected
            ? {
                kind: selected.kind,
                item: {
                  key: selected.entity.key,
                  name: selected.entity.name,
                  artist: selected.entity.artist,
                  uri: selected.entity.uri,
                },
              }
            : null
        }
        query={detailQuery.toString()}
        timezone={report.filters.timezone}
        onClose={() => setSelected(null)}
      />
    </>
  );
}
