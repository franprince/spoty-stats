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
  onSection,
}: {
  section: string;
  query: string;
  timezone: string;
  onSection: (id: string) => void;
}) {
  const current = sections.find((item) => item.id === section) ?? sections[0];
  const props = { query, timezone };
  return (
    <div className="moments">
      <SectionTabs
        label="Moments sections"
        sections={sections}
        current={current.id}
        onSelect={onSection}
      />
      <div className="moments-body">
        {/* Keyed so a failed section resets when another section or selection is chosen. */}
        <ErrorBoundary
          tier="section"
          name={current.label}
          title={`${current.label} couldn’t be shown.`}
          description="The rest of the page is unaffected."
          resetKey={`${current.id}:${query}`}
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
