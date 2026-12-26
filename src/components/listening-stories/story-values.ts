import type { StoryValue } from '../../shared/listening-stories';
export type Metric = 'events' | 'share' | 'hours';
export const oneDecimal = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 1,
});
export const percent = (value: number) => `${(value * 100).toFixed(1)}%`;
export const valueOf = (item: StoryValue, metric: Metric) =>
  metric === 'events'
    ? item.events
    : metric === 'share'
      ? item.share * 100
      : item.measured_ms / 3600000;
