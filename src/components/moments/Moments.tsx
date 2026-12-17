import { useEffect, useState } from 'react';
import { navigation } from '../../navigation';
import { SectionTabs } from '../SectionTabs';
import { Milestones } from './Milestones';
import { OnThisDay } from './OnThisDay';
import '../query-feedback.css';
import './moments.css';
import { ErrorBoundary } from '../ui';

const sections = navigation.find((n) => n.id === 'moments')!.sections;

export function Moments({
  section,
  query,
  timezone,
  archiveEmpty,
  onOpenImport,
  onAllHistory,
  onSection,
}: {
  section: string;
  query: string;
  timezone: string;
  archiveEmpty?: boolean;
  onOpenImport?: () => void;
  onAllHistory?: () => void;
  onSection: (id: string) => void;
}) {
  const current = sections.find((item) => item.id === section) ?? sections[0];
  const props = { query, timezone, archiveEmpty, onOpenImport, onAllHistory };
  // The day On this day showed when it asked for All history, carried over
  // the remount that the new selection causes; any other change starts fresh.
  const [carry, setCarry] = useState<{
    from: string;
    day: string | null;
  } | null>(null);
  const carried = carry && carry.from !== query ? carry : null;
  useEffect(() => {
    if (carry && carry.from !== query) setCarry(null);
  }, [carry, query]);
  const toAllHistory =
    onAllHistory &&
    ((day: string | null) => {
      setCarry({ from: query, day });
      onAllHistory();
    });
  return (
    <div className="moments">
      <SectionTabs
        label="Moments sections"
        sections={sections}
        current={current.id}
        onSelect={onSection}
      />
      <div className="moments-body">
        {/* Keyed so each section or selection starts afresh: a picked day, an
            open detail or a failure never carries over to the next one. */}
        <ErrorBoundary
          key={`${current.id}:${query}`}
          tier="section"
          name={current.label}
          title={`${current.label} couldn’t be shown.`}
          description="The rest of the page is unaffected."
        >
          {current.id === 'milestones' ? (
            <Milestones {...props} />
          ) : (
            <OnThisDay
              {...props}
              onAllHistory={toAllHistory}
              carried={carried}
            />
          )}
        </ErrorBoundary>
      </div>
    </div>
  );
}
