import { counted } from '../../shared/labels';
import type { StoryMetric, StoryValue } from '../../shared/listening-stories';
export type Metric = StoryMetric;
type StoryMetricValue = Pick<StoryValue, 'events' | 'measured_ms' | 'share'>;
export const oneDecimal = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 1,
});
export const percent = (value: number) => `${(value * 100).toFixed(1)}%`;
export const valueOf = (item: StoryMetricValue, metric: Metric) =>
  metric === 'events'
    ? item.events
    : metric === 'share'
      ? item.share * 100
      : item.measured_ms / 3600000;
export const compareStoryValues = (
  a: StoryValue,
  b: StoryValue,
  metric: Metric,
) =>
  valueOf(b, metric) - valueOf(a, metric) ||
  b.events - a.events ||
  a.name.localeCompare(b.name);
export const formatStoryMetric = (item: StoryMetricValue, metric: Metric) =>
  metric === 'share'
    ? percent(item.share)
    : metric === 'events'
      ? counted(item.events, 'event', undefined, oneDecimal)
      : `${valueOf(item, 'hours').toFixed(1)} h`;
