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
  const width = 720,
    height = 220;
  const maximum = Math.max(
    1,
    ...points.map((point) =>
      series.reduce((sum, item) => sum + (point.values[item.key] || 0), 0),
    ),
  );
  const x = (i: number) =>
    points.length < 2 ? width / 2 : (i * width) / (points.length - 1);
  const y = (value: number) => height - (value / maximum) * height;
  const stacks = points.map((point) => {
    let sum = 0;
    return series.map((item) => {
      const lower = sum;
      sum += point.values[item.key] || 0;
      return [lower, sum];
    });
  });
  const segments: number[][] = [];
  points.forEach((point, i) => {
    if (point.missing) return;
    if (i === 0 || points[i - 1].missing) segments.push([]);
    segments.at(-1)!.push(i);
  });
  return (
    <>
      <div
        className="story-chart"
        tabIndex={0}
        role="img"
        aria-label={`Monthly stacked landscape in ${unit}. Straight boundaries; empty months are gaps. Values in the table below.`}
      >
        <svg viewBox={`-48 -12 ${width + 62} ${height + 44}`}>
          {[0, 0.5, 1].map((fraction) => (
            <g key={fraction}>
              <line
                x1={0}
                x2={width}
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
          {!!points.length && (
            <line
              x1={x(index)}
              x2={x(index)}
              y1={0}
              y2={height}
              className="story-cursor"
            />
          )}
          <text x={0} y={height + 25} className="story-axis">
            {points[0]?.month}
          </text>
          <text
            x={width}
            y={height + 25}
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
      <details>
        <summary>Monthly values ({unit})</summary>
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
      </details>
    </>
  );
}
