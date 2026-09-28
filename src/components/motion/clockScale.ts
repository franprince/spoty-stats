import type { ListeningPatterns } from '../../shared/insights';
export const clockScale = (
  clocks: ListeningPatterns['clocks'],
  contentType: string,
) =>
  Math.max(
    0.01,
    ...clocks
      .filter((c) => c.entity.content_type === contentType)
      .flatMap((c) => [
        ...c.hours.map((n) => n / Math.max(1, c.count)),
        ...c.baseline_hours.map((n) => n / Math.max(1, c.baseline_count)),
      ]),
  );
