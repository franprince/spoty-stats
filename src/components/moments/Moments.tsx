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
            <OnThisDay {...props} />
          )}
        </ErrorBoundary>
      </div>
    </div>
  );
}
