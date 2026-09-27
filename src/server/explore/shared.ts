import type { createAnalytics } from '../analytics';

export type Analytics = ReturnType<typeof createAnalytics>;
export const daysBetween = (earlier: string, later: string) =>
  Math.round(
    (Date.parse(later + 'T12:00:00Z') - Date.parse(earlier + 'T12:00:00Z')) /
      86400000,
  );
