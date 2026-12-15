import type { HomeTimeline } from './home-timeline';
import type { Preferences } from './preferences';

export interface PublicHomeBootstrap {
  timezone: string;
  built_at: string;
  timeline: Omit<HomeTimeline, 'revision'>;
  frames: {
    defaultFrame?: Preferences['defaultFrame'];
    frames: NonNullable<Preferences['frames']>;
  };
}

export interface PublicPageState {
  available: boolean;
  enabled: boolean;
  path: string | null;
  built_at: string | null;
  empty: boolean;
}
