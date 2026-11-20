import { useEffect, useState } from 'react';
import { identityColor } from '../../../components/motion/identityColor';
import { TapeDeck, type Reels } from '../../../components/motion/TapeDeck';
import { NAMES } from '../fixtures';
import { Picture } from '../Picture';
import { Tile } from '../Tile';

export const title = 'TapeDeck';
export const order = 80;

const FIRST = 2015;
const LAST = 2025;
const BLANK = new Set([2017, 2019, 2023]);
const LEADERS = [NAMES.short, NAMES.cjk, NAMES.long, NAMES.longCjk];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];

// The gallery winds for 600ms after a step; the deck itself owns no timers.
const WIND_MS = 600;

function Rewinding() {
  const [year, setYear] = useState(2021);
  const [reels, setReels] = useState<Reels>('still');
  const [level, setLevel] = useState(0.6);
  const [tape, setTape] = useState((2021 - FIRST) / (LAST - FIRST));
  useEffect(() => {
    if (reels === 'still') return;
    const timer = setTimeout(() => setReels('still'), WIND_MS);
    return () => clearTimeout(timer);
  }, [reels, year]);
  const step = (by: -1 | 1) => {
    const next = Math.min(Math.max(year + by, FIRST), LAST);
    setReels(by < 0 ? 'rewind' : 'wind');
    setYear(next);
    setTape((next - FIRST) / (LAST - FIRST));
    setLevel(BLANK.has(next) ? 0 : 0.3 + ((next * 7) % 6) / 10);
  };
  const blank = BLANK.has(year);
  const leader = LEADERS[year % LEADERS.length];
  // The plate and the keys are the page's, read and operable inside the deck.
  return (
    <>
      <span className="kit-gallery-wide">
        <TapeDeck
          title={String(year)}
          subtitle={
            blank
              ? 'No records on this date'
              : `${WEEKDAYS[year % WEEKDAYS.length]} · ${leader}`
          }
          picture={<Picture name={leader} />}
          color={identityColor(leader)}
          blank={blank}
          counter={String(year)}
          reels={reels}
          progress={tape}
          level={level}
          plate={
            <>
              <span className="kit-gallery-plate-name">Time machine</span>
              <span className="kit-gallery-plate-model">
                19 November, every year
              </span>
            </>
          }
        >
          <span
            className="kit-gallery-keys"
            role="group"
            aria-label="Transport"
          >
            <button
              type="button"
              disabled={year === FIRST}
              onClick={() => step(-1)}
            >
              Earlier
            </button>
            <button
              type="button"
              disabled={year === LAST}
              onClick={() => step(1)}
            >
              Later
            </button>
          </span>
        </TapeDeck>
      </span>
      <label className="kit-gallery-range">
        Level
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={level}
          onChange={(e) => setLevel(Number(e.target.value))}
        />
      </label>
      <label className="kit-gallery-range">
        Tape
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={tape}
          onChange={(e) => setTape(Number(e.target.value))}
        />
      </label>
    </>
  );
}

export function Section() {
  return (
    <>
      <Tile title="Rewinding" moment="tape-deck-rewinding">
        <Rewinding />
      </Tile>
      <Tile title="Blank year">
        <span className="kit-gallery-wide">
          <TapeDeck
            title="2017"
            subtitle="No records on this date"
            color={identityColor(NAMES.short)}
            blank
            counter="2017"
            progress={0.2}
            level={0}
          />
        </span>
      </Tile>
      <Tile title="Fast-forward">
        <span className="kit-gallery-wide">
          <TapeDeck
            title="Import"
            subtitle="Reading your history"
            color={identityColor(NAMES.long)}
            counter="42%"
            reels="wind"
            progress={0.42}
          />
        </span>
      </Tile>
      <Tile title="A slow turn">
        <span className="kit-gallery-wide">
          <TapeDeck
            title="On repeat"
            subtitle={NAMES.cjk}
            picture={<Picture name={NAMES.cjk} />}
            color={identityColor(NAMES.cjk)}
            reels="play"
            turn="6s"
            progress={0.3}
          />
        </span>
      </Tile>
      <Tile title="Shrink-to-fit host">
        <span className="kit-gallery-shrink">
          <TapeDeck
            title="2018"
            subtitle={NAMES.short}
            picture={<Picture name={NAMES.short} />}
            color={identityColor(NAMES.short)}
          />
        </span>
        <p className="kit-gallery-note">
          An inline-block host with no width: the deck keeps its 180px floor.
        </p>
      </Tile>
      <Tile title="Cassette only">
        <span className="kit-gallery-narrow">
          <TapeDeck
            title="2024"
            subtitle={NAMES.longCjk}
            picture={<Picture name={NAMES.longCjk} />}
            color={identityColor(NAMES.longCjk)}
            reels="play"
            progress={0.7}
          />
        </span>
      </Tile>
    </>
  );
}
