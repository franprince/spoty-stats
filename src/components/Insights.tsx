import { memo, useCallback, type MouseEvent } from 'react';
import type { HabitsReport } from '../shared/types';
import { isPlainLeftClick, locationSearch } from '../navigation';
import { useInsightEntityDetails } from './useInsightEntityDetails';
import { useSectionScrollspy } from './insights/useSectionScrollspy';
import type { EntityName } from './insights/types';
import { PatternLab } from './PatternLab';
import { InsightMetrics } from './insights/InsightMetrics';
import { WeeklyPulse } from './insights/WeeklyPulse';
import { Dayparts } from './insights/Dayparts';
import { ArtistConnections } from './insights/ArtistConnections';
import { ArtistDepth } from './insights/ArtistDepth';
import { TrackReturns } from './insights/TrackReturns';
import { MonthlySoundtrack } from './insights/MonthlySoundtrack';
import './insights/insights.css';

const INSIGHT_SECTIONS = [
  { id: 'insights-patterns', label: 'Patterns' },
  { id: 'insights-rhythm', label: 'Rhythms' },
  { id: 'insights-connections', label: 'Connections' },
  { id: 'insights-returns', label: 'Returns' },
  { id: 'insights-evolution', label: 'Evolution' },
] as const;

const INSIGHT_SECTION_IDS = INSIGHT_SECTIONS.map((section) => section.id);

const InsightsSectionNav = memo(function InsightsSectionNav() {
  const { activeId, navRef, jumpToSection } =
    useSectionScrollspy(INSIGHT_SECTION_IDS);

  return (
    <nav ref={navRef} className="section-index" aria-label="Insights sections">
      {INSIGHT_SECTIONS.map(({ id, label }) => (
        <a
          key={id}
          href={`#${id}`}
          aria-current={activeId === id ? 'location' : undefined}
          onClick={(event) => jumpToSection(id, event)}
        >
          {label}
        </a>
      ))}
    </nav>
  );
});

const InsightsSections = memo(function InsightsSections({
  report,
  name,
  onOpenSection,
  rediscoveryHref,
  sessionsHref,
}: {
  report: Pick<HabitsReport, 'insights' | 'filters'>;
  name: EntityName;
  onOpenSection?: (id: string) => void;
  rediscoveryHref: string;
  sessionsHref: string;
}) {
  const { insights: data } = report;
  const openRediscovery = useCallback(() => {
    onOpenSection?.('rediscovery');
  }, [onOpenSection]);
  const openSection = (id: string) => (event: MouseEvent) => {
    if (!onOpenSection || !isPlainLeftClick(event.nativeEvent)) return;
    event.preventDefault();
    onOpenSection(id);
  };

  return (
    <>
      <InsightMetrics totals={data.totals} />

      <section id="insights-patterns" className="insight-section" tabIndex={-1}>
        <PatternLab data={data.patterns} name={name} />
      </section>

      <section id="insights-rhythm" className="insight-section" tabIndex={-1}>
        <WeeklyPulse
          heatmap={data.heatmap}
          events={data.totals.events}
          timezone={report.filters.timezone}
          name={name}
        />

        <Dayparts dayparts={data.dayparts} totals={data.totals} name={name} />
      </section>

      <section
        id="insights-connections"
        className="insight-section"
        tabIndex={-1}
      >
        <ArtistConnections
          connections={data.connections}
          connected_transitions={data.connected_transitions}
          name={name}
        />
      </section>

      <section id="insights-returns" className="insight-section" tabIndex={-1}>
        <TrackReturns
          repeat_runs={data.repeat_runs}
          rediscoveries={data.rediscoveries}
          timezone={report.filters.timezone}
          name={name}
          rediscoveryHref={rediscoveryHref}
          onOpenRediscovery={onOpenSection ? openRediscovery : undefined}
        />
      </section>

      <section
        id="insights-evolution"
        className="insight-section"
        tabIndex={-1}
      >
        <MonthlySoundtrack recordedMonths={data.months} name={name} />

        <ArtistDepth artist_depth={data.artist_depth} name={name} />
      </section>
      <details className="ui-panel insights-methods">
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
          reconstruct continuous listening sessions{' '}
          <a
            className="insights-inline-link"
            href={sessionsHref}
            onClick={openSection('sessions')}
          >
            (view continuous sittings in Sessions →)
          </a>
          . Runs and pairings require both events inside the selection; returns
          use the complete earlier archive. Missing records can affect every
          pattern. Longest runs and returns show up to eight results; artist
          depth shows up to twelve.
        </p>
      </details>
    </>
  );
});

export function Insights({
  report,
  query,
  onOpenSection,
  hrefForSection,
}: {
  report: Pick<HabitsReport, 'insights' | 'filters'>;
  query: string;
  onOpenSection?: (id: string) => void;
  hrefForSection?: (id: string) => string;
}) {
  const { name, dialog } = useInsightEntityDetails(
    query,
    report.filters.timezone,
  );
  const sectionHref = (id: string) =>
    hrefForSection
      ? hrefForSection(id)
      : locationSearch({
          tab: 'explore',
          section: id,
          filters: report.filters,
        });

  return (
    <>
      <InsightsSectionNav />
      <InsightsSections
        report={report}
        name={name}
        onOpenSection={onOpenSection}
        rediscoveryHref={sectionHref('rediscovery')}
        sessionsHref={sectionHref('sessions')}
      />
      {dialog}
    </>
  );
}
