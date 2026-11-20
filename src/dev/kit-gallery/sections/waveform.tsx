import { useState } from 'react';
import { identityColor } from '../../../components/motion/identityColor';
import {
  Waveform,
  type WaveBand,
  type WaveBar,
} from '../../../components/motion/Waveform';
import { NAMES } from '../fixtures';
import { Tile } from '../Tile';

export const title = 'Waveform';
export const order = 60;

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const GAP = 15;
// Who led each month: two long runs (the bands) among short ones.
const leaderOf = (i: number) =>
  i >= 3 && i < 11
    ? NAMES.short
    : i >= 20 && i < 31
      ? NAMES.longCjk
      : [NAMES.long, NAMES.cjk][i % 2];

// Three years of months, 2023 to 2025: a tick each January, one gap with no
// listens, and the last month still running.
const BARS: WaveBar[] = Array.from({ length: 36 }, (_, i) => {
  const year = 2023 + Math.floor(i / 12);
  const month = MONTHS[i % 12];
  const leader = leaderOf(i);
  const gap = i === GAP;
  return {
    key: `${year}-${i % 12}`,
    value: gap ? 0 : 40 + ((i * 37) % 60),
    label: gap
      ? `${month} ${year}: no listens`
      : `${month} ${year}: led by ${leader}`,
    color: identityColor(leader),
    tick: i % 12 === 0 ? String(year) : undefined,
    disabled: gap || undefined,
    hollow: i === 35 || undefined,
  };
});

const BANDS: WaveBand[] = [
  {
    start: 3,
    span: 8,
    color: identityColor(NAMES.short),
    label: NAMES.short,
    detail: ', 8 months in a row',
  },
  {
    start: 20,
    span: 11,
    color: identityColor(NAMES.longCjk),
    label: NAMES.longCjk,
    detail: ', 11 months in a row',
  },
];

function Scrubber() {
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <div className="kit-gallery-wide kit-gallery-span">
      <Waveform
        bars={BARS}
        bands={BANDS}
        selected={selected}
        onSelect={(key) => setSelected(key)}
        label="Months, 2023 to 2025"
      />
    </div>
  );
}

// The busiest month, where a read-only wave's playhead rests.
const PEAK = BARS.reduce((top, bar) => (bar.value > top.value ? bar : top));

function ReadOnly() {
  return (
    <div className="kit-gallery-wide kit-gallery-span">
      <Waveform
        readOnly
        look="mirrored"
        bars={BARS}
        bands={BANDS}
        selected={PEAK.key}
        tag={{ title: 'Most listens', text: PEAK.label.split(':')[0] }}
        label={`Listens per month, Jan 2023 to Dec 2025. Most in ${PEAK.label.split(':')[0]}.`}
      />
    </div>
  );
}

export function Section() {
  return (
    <>
      <Tile title="Scrubber" moment="waveform-scrubber">
        <Scrubber />
      </Tile>
      <Tile title="Read-only" moment="waveform-read-only">
        <ReadOnly />
      </Tile>
    </>
  );
}
