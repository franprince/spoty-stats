import { useState } from 'react';
import { navigation } from '../../navigation';
import { Milestones } from './Milestones';
import { OnThisDay } from './OnThisDay';
import type { PanelProps } from './panel-query';
import '../query-feedback.css';
import './moments.css';
import { ErrorBoundary } from '../ui';

const sections = navigation.find((n) => n.id === 'moments')!.sections;

export function Moments({
  section,
  query,
  filters,
  archive,
  timezone,
  archiveEmpty,
  recovery,
  day,
  onDayChange,
  onOpenActivityDay,
}: PanelProps & {
  section: string;
  day?: string;
  onDayChange?: (day: string | null) => void;
  onOpenActivityDay?: (day: string) => void;
}) {
  const current = sections.find((item) => item.id === section) ?? sections[0];
  const props = {
    query,
    filters,
    archive,
    timezone,
    archiveEmpty,
    recovery,
  };
  // Carries heading focus and anchor todayDay across the remount caused by
  // "Switch to All history"; when rendered without URL-managed day state,
  // also carries the picked day across that switch.
  const [carry, setCarry] = useState<{
    from: string;
    to?: string;
    day?: string | null;
    todayDay: string | null;
  } | null>(null);
  const [seen, setSeen] = useState(query);
  if (seen !== query) {
    setSeen(query);
    // Only the first change after the switch carries across the remount.
    setCarry(carry && carry.from === seen ? { ...carry, to: query } : null);
  }
  const carried = carry?.to === query ? carry : null;
  const allHistory = recovery?.onAllHistory;
  const toAllHistory =
    allHistory &&
    ((pickedDay: string | null, todayDay: string | null) => {
      setCarry({
        from: query,
        ...(day === undefined ? { day: pickedDay } : {}),
        todayDay,
      });
      allHistory();
    });
  return (
    <div className="moments">
      <div className="moments-body">
        {/* Keyed so each section or selection starts afresh: an open detail or
            failure never carries over to the next one. */}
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
              day={day}
              onDayChange={onDayChange}
              onOpenActivityDay={onOpenActivityDay}
              onAllHistory={toAllHistory}
              carried={carried}
            />
          )}
        </ErrorBoundary>
      </div>
    </div>
  );
}
