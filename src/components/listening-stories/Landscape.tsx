import { memo, useMemo, useState } from 'react';
import { identityColor } from '../motion/identityColor';

export interface LandscapeSeries {
  key: string;
  name: string;
}
export interface LandscapePoint {
  month: string;
  values: Record<string, number>;
  missing?: boolean;
}

const WIDTH = 720;
const HEIGHT = 220;

const xPosition = (i: number, length: number) =>
  length < 2 ? WIDTH / 2 : (i * WIDTH) / (length - 1);

const LandscapeBands = memo(function LandscapeBands({
  series,
  points,
  selected,
}: {
  series: LandscapeSeries[];
  points: LandscapePoint[];
  selected: string;
}) {
  const { maximum, stacks, segments } = useMemo(() => {
    const max = Math.max(
      1,
      ...points.map((point) =>
        series.reduce((sum, item) => sum + (point.values[item.key] || 0), 0),
      ),
    );
    const stacked = points.map((point) => {
      let sum = 0;
      return series.map((item) => {
        const lower = sum;
        sum += point.values[item.key] || 0;
        return [lower, sum] as const;
      });
    });
    const segs: number[][] = [];
    points.forEach((point, i) => {
      if (point.missing) return;
      if (i === 0 || points[i - 1].missing) segs.push([]);
      segs.at(-1)!.push(i);
    });
    return { maximum: max, stacks: stacked, segments: segs };
  }, [series, points]);

  const x = (i: number) => xPosition(i, points.length);
  const y = (value: number) => HEIGHT - (value / maximum) * HEIGHT;

  return (
    <>
      {[0, 0.5, 1].map((fraction) => (
        <g key={fraction}>
          <line
            x1={0}
            x2={WIDTH}
            y1={y(maximum * fraction)}
            y2={y(maximum * fraction)}
            className="story-grid"
          />
          <text
            x={-8}
            y={y(maximum * fraction) + 4}
            textAnchor="end"
            className="story-axis"
          >
            {(maximum * fraction).toLocaleString(undefined, {
              maximumFractionDigits: 1,
            })}
          </text>
        </g>
      ))}
      {series.map((item, band) => (
        <g
          key={item.key}
          fill={identityColor(item.key)}
          opacity={!selected || selected === item.key ? 0.88 : 0.22}
        >
          {segments.map((segment, part) =>
            segment.length === 1 ? (
              <rect
                key={part}
                x={x(segment[0]) - 3}
                width={6}
                y={y(stacks[segment[0]][band][1])}
                height={
                  y(stacks[segment[0]][band][0]) -
                  y(stacks[segment[0]][band][1])
                }
              />
            ) : (
              <path
                key={part}
                d={`M ${segment.map((i) => `${x(i)},${y(stacks[i][band][1])}`).join(' L ')} L ${[
                  ...segment,
                ]
                  .reverse()
                  .map((i) => `${x(i)},${y(stacks[i][band][0])}`)
                  .join(' L ')} Z`}
              />
            ),
          )}
        </g>
      ))}
    </>
  );
});

const LandscapeLegend = memo(function LandscapeLegend({
  series,
  selected,
  onSelect,
}: {
  series: LandscapeSeries[];
  selected: string;
  onSelect: (key: string) => void;
}) {
  return (
    <div className="story-legend">
      {series.map((item) => (
        <button
          key={item.key}
          aria-pressed={selected === item.key}
          onClick={() => onSelect(selected === item.key ? '' : item.key)}
        >
          <i style={{ background: identityColor(item.key) }} />
          {item.name}
        </button>
      ))}
    </div>
  );
});

const LandscapeTable = memo(function LandscapeTable({
  series,
  points,
  unit,
  onSeek,
}: {
  series: LandscapeSeries[];
  points: LandscapePoint[];
  unit: string;
  onSeek: (index: number) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Monthly values ({unit})</summary>
      {open && (
        <div className="story-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Month</th>
                {series.map((item) => (
                  <th key={item.key}>{item.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {points.map((point, i) => (
                <tr key={point.month}>
                  <th>
                    <button onClick={() => onSeek(i)}>{point.month}</button>
                  </th>
                  {series.map((item) => (
                    <td key={item.key}>
                      {point.missing
                        ? 'No records'
                        : (point.values[item.key] || 0).toLocaleString(
                            undefined,
                            { maximumFractionDigits: 1 },
                          )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
});

export function Landscape({
  series,
  points,
  index,
  selected,
  onSelect,
  onSeek,
  unit,
}: {
  series: LandscapeSeries[];
  points: LandscapePoint[];
  index: number;
  selected: string;
  onSelect: (key: string) => void;
  onSeek: (index: number) => void;
  unit: string;
}) {
  const cursorX = xPosition(index, points.length);
  return (
    <>
      <div
        className="story-chart"
        tabIndex={0}
        role="img"
        aria-label={`Monthly stacked landscape in ${unit}. Straight boundaries; empty months are gaps. Values in the table below.`}
      >
        <svg viewBox={`-48 -12 ${WIDTH + 62} ${HEIGHT + 44}`}>
          <LandscapeBands series={series} points={points} selected={selected} />
          {!!points.length && (
            <line
              x1={cursorX}
              x2={cursorX}
              y1={0}
              y2={HEIGHT}
              className="story-cursor"
            />
          )}
          <text x={0} y={HEIGHT + 25} className="story-axis">
            {points[0]?.month}
          </text>
          <text
            x={WIDTH}
            y={HEIGHT + 25}
            textAnchor="end"
            className="story-axis"
          >
            {points.at(-1)?.month}
          </text>
        </svg>
      </div>
      <p className="story-scroll-hint">
        Scroll the chart sideways for readable dates and values, or open the
        monthly values table below.
      </p>
      <LandscapeLegend
        series={series}
        selected={selected}
        onSelect={onSelect}
      />
      <LandscapeTable
        series={series}
        points={points}
        unit={unit}
        onSeek={onSeek}
      />
    </>
  );
}
