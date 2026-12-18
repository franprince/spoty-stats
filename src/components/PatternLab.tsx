import type { ListeningPatterns } from '../shared/insights';
import type { ArtistName } from './pattern-lab/types';
import { ArtistClock } from './pattern-lab/ArtistClock';
import { SharedDays } from './pattern-lab/SharedDays';
import { TasteShifts } from './pattern-lab/TasteShifts';
import { Boomerangs } from './pattern-lab/Boomerangs';
import './patterns.css';

export function PatternLab({
  data,
  name,
}: {
  data: ListeningPatterns;
  name: ArtistName;
}) {
  return (
    <div className="pattern-lab">
      <div className="pattern-heading">
        <span className="ui-kicker is-row">THE CURIOSITY CABINET</span>
        <h2>A little stranger. A little more you.</h2>
        <p>
          Explore the tiny rituals and unexpected relationships hiding in your
          archive.
        </p>
      </div>
      <div className="pattern-grid">
        <ArtistClock clocks={data.clocks} name={name} />
        <SharedDays shared_days={data.shared_days} name={name} />
        <TasteShifts taste_shifts={data.taste_shifts} name={name} />
        <Boomerangs boomerangs={data.boomerangs} name={name} />
      </div>
    </div>
  );
}
