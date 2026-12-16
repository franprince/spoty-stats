import type { LifeChapter } from '../../../src/shared/explore';
import type { HomeTimeline } from '../../../src/shared/home-timeline';
import type { EraName } from '../../../src/shared/listening-stories';
import type { Milestones } from '../../../src/shared/milestones';
import type { OnThisDay } from '../../../src/shared/on-this-day';
import type { WeeklyFavorite } from '../../../src/shared/types';
import { report } from './report';

/** One listened month, so the timeline has something to show beside the panels. */
export const oneMonthTimeline: HomeTimeline = {
  revision: '1:1',
  period: { from: null, to: null },
  from: '2025-02-01',
  to: '2025-02-28',
  truncated: false,
  summary: {
    events: 0,
    measured_ms: 0,
    measured_events: 0,
    active_days: 0,
    months: 0,
    leaders: [],
    songs: [],
    albums: [],
  },
  months: [
    {
      month: '2025-02',
      events: 50,
      measured_ms: 3600000,
      measured_events: 50,
      active_days: 9,
      partial: false,
      supported: true,
      leaders: [],
      songs: [],
      albums: [],
    },
  ],
  media: {},
};
export const emptyOnThisDay: OnThisDay = {
  day: '2026-11-18',
  today: true,
  content: 'music',
  first_day: null,
  years: [],
  media: {},
};
export const emptyMilestones: Milestones = {
  today: '2026-11-18',
  content: 'music',
  events: 0,
  first_day: null,
  measured_ms: 0,
  measured_events: 0,
  total: 0,
  reached: [],
  next: {
    listens: { from: 0, threshold: 1000, remaining: 1000 },
    hours: null,
  },
  upcoming: [],
  media: {},
};
const response = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status });
/** Home's requests, each replaceable; anything else is a 404. */
export function homeReply(
  url: string,
  bodies: {
    timeline?: HomeTimeline;
    onThisDay?: OnThisDay;
    milestones?: Milestones;
    chapters?: LifeChapter[];
    eraNames?: EraName[];
    weekly?: WeeklyFavorite[];
  } = {},
) {
  if (url.startsWith('/api/home-timeline'))
    return response(bodies.timeline ?? oneMonthTimeline);
  if (url.startsWith('/api/on-this-day'))
    return response(bodies.onThisDay ?? emptyOnThisDay);
  if (url.startsWith('/api/milestones'))
    return response(bodies.milestones ?? emptyMilestones);
  if (url === '/api/chapters')
    return response({ chapters: bodies.chapters ?? [] });
  if (url === '/api/listening-era-names')
    return response({ era_names: bodies.eraNames ?? [] });
  if (url.startsWith('/api/weekly-favorites'))
    return response({ weekly: bodies.weekly ?? [] });
  // Life chapters read the dashboard report.
  if (url.startsWith('/api/report'))
    return response({ ...report, weekly: bodies.weekly ?? [] });
  return response({ error: 'Not stubbed.' }, 404);
}
