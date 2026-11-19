import { Component, type ReactNode } from 'react';
import { navigation } from '../../navigation';
import { SectionTabs } from '../SectionTabs';
import { Milestones } from './Milestones';
import { OnThisDay } from './OnThisDay';
import '../query-feedback.css';
import './moments.css';

const sections = navigation.find((n) => n.id === 'moments')!.sections;

/** A section that cannot render never takes the rest of the page down with it. */
class SectionBoundary extends Component<
  { name: string; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section className="panel moments-panel" aria-label={this.props.name}>
        <div className="query-error error" role="alert">
          <div>
            <strong>{this.props.name} couldn’t be shown.</strong>
            <span>The rest of the page is unaffected.</span>
          </div>
          <button
            type="button"
            onClick={() => this.setState({ failed: false })}
          >
            Try again
          </button>
        </div>
      </section>
    );
  }
}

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
        <SectionBoundary key={`${current.id}:${query}`} name={current.label}>
          {current.id === 'milestones' ? (
            <Milestones {...props} />
          ) : (
            <OnThisDay {...props} />
          )}
        </SectionBoundary>
      </div>
    </div>
  );
}
