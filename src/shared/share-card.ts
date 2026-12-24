import type { HomeTimeline } from './home-timeline';
import type { Preferences } from './preferences';

export const shareCardWidth = 1200;
export const shareCardHeight = 630;
export const shareCardImageFallbackMarker = 'share-card:image-fallback';

export interface ShareCardLeader {
  name: string;
  image: string | null;
}

export interface ShareCardData {
  hours: number | null;
  events: number;
  months: number;
  since: string | null;
  leaders: ShareCardLeader[];
}

export function shareCardData(
  timeline: Pick<HomeTimeline, 'from' | 'summary' | 'media'>,
  frames: NonNullable<Preferences['frames']> = {},
): ShareCardData {
  const { summary } = timeline;
  return {
    hours:
      summary.measured_events > 0
        ? Math.round(summary.measured_ms / 3600000)
        : null,
    events: summary.events,
    months: summary.months,
    since: timeline.from?.slice(0, 4) ?? null,
    leaders: summary.leaders.slice(0, 5).map((leader) => ({
      name: leader.name,
      // The owner's choice of initials over the catalog picture holds here too.
      image:
        frames[`artist:${leader.key}`]?.source === 'Initials'
          ? null
          : (timeline.media[`artist:${leader.key}`]?.image ?? null),
    })),
  };
}

const count = new Intl.NumberFormat('en');

export function shareCardHeadline(data: ShareCardData) {
  return data.hours !== null && data.hours > 0
    ? {
        value: count.format(data.hours),
        unit: data.hours === 1 ? 'hour of music' : 'hours of music',
      }
    : {
        value: count.format(data.events),
        unit: data.events === 1 ? 'listen' : 'listens',
      };
}
