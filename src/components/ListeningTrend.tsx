import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DashboardReport } from '../shared/types';

export default function ListeningTrend({
  daily,
}: {
  daily: DashboardReport['daily'];
}) {
  const monthly = daily.length > 180;
  const buckets = new Map<string, { date: string; hours: number }>();
  for (const day of daily) {
    const date = monthly ? day.date.slice(0, 7) : day.date;
    const item = buckets.get(date) || { date, hours: 0 };
    item.hours += day.measured_ms / 3600000;
    buckets.set(date, item);
  }
  return (
    <>
      <div className="section-heading">
        <div>
          <h2>Your listening over time</h2>
          <p>
            {monthly ? 'Monthly' : 'Daily'} measured hours. Archive gaps may
            exist.
          </p>
        </div>
      </div>
      <div
        className="chart"
        role="img"
        aria-label="Measured listening hours over the selected period"
      >
        <ResponsiveContainer
          width="100%"
          height="100%"
          initialDimension={{ width: 600, height: 300 }}
        >
          <AreaChart
            data={[...buckets.values()]}
            margin={{ top: 15, right: 12, bottom: 0, left: 0 }}
          >
            <CartesianGrid
              stroke="var(--line)"
              vertical={false}
              strokeDasharray="4 5"
            />
            <XAxis
              dataKey="date"
              axisLine={false}
              tickLine={false}
              tick={{ fill: 'var(--muted)', fontSize: 12 }}
              minTickGap={45}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              tick={{ fill: 'var(--muted)', fontSize: 12 }}
              width={42}
            />
            <Tooltip
              contentStyle={{
                background: 'var(--surface)',
                border: '1px solid var(--line)',
                color: 'var(--text)',
                borderRadius: 12,
              }}
            />
            <Area
              type="linear"
              dataKey="hours"
              name="Measured hours"
              stroke="var(--chart-purple)"
              fill="var(--purple-soft)"
              strokeWidth={2.5}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}
