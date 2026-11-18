import { Component, type ReactNode } from 'react';
import type { PanelProps } from './panel-query';
import { OnThisDay } from './OnThisDay';
import { Milestones } from './Milestones';
import '../query-feedback.css';
import './home-panels.css';

/** A panel that cannot render never takes the monthly timeline down with it. */
class PanelBoundary extends Component<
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
      <section className="panel home-panel" aria-label={this.props.name}>
        <div className="query-error error" role="alert">
          <div>
            <strong>{this.props.name} couldn’t be shown.</strong>
            <span>The rest of Home is unaffected.</span>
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

/** Secondary Home panels. Each loads its own data after the timeline has answered. */
export function HomePanels(props: PanelProps) {
  return (
    <div className="home-panels">
      <PanelBoundary name="On this day">
        <OnThisDay {...props} />
      </PanelBoundary>
      <PanelBoundary name="Milestones">
        <Milestones {...props} />
      </PanelBoundary>
    </div>
  );
}
