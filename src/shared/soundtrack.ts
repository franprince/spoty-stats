export const soundtrackThemes = {
  mixtape: 'Mixtape',
  'phase-shift': 'Phase Shift',
  'night-drive': 'Night Drive',
};
export type SoundtrackTheme = keyof typeof soundtrackThemes;
export const soundtrackLanguages = { en: 'English', es: 'Español' };
export type SoundtrackLanguage = keyof typeof soundtrackLanguages;
export const soundtrackDefaultTitles: Record<SoundtrackLanguage, string> = {
  en: 'My changing soundtrack',
  es: 'Mi banda sonora',
};

export type SoundtrackMode = 'rolling' | 'year' | 'cumulative';
export interface SoundtrackOptions {
  period: 'full' | 'custom';
  from: string;
  to: string;
  timezone: string;
  mode: SoundtrackMode;
  metric: 'hours' | 'events';
  top: 5 | 7 | 10;
  seconds: number;
  theme: SoundtrackTheme;
  title: string;
  language: SoundtrackLanguage;
  /** Lowercase genre names, sorted. A listen with any of them is left out. */
  exclude_genres: string[];
  /** Artist keys, sorted. Their listens are left out. */
  exclude_artists: string[];
}
export interface SoundtrackBounds {
  revision: number;
  timezone: string;
  from: string | null;
  to: string | null;
  first: string | null;
  last: string | null;
}
export interface SoundtrackChoices {
  genres: string[];
  /** The most played artists, for the exclusion list. */
  artists: { key: string; name: string }[];
}
/** What the studio needs before a preview: the period and the genres to offer. */
export interface SoundtrackSetup extends SoundtrackBounds, SoundtrackChoices {}
export interface SoundtrackArtist {
  key: string;
  name: string;
  value: number;
  rank: number;
}
export interface SoundtrackStep {
  date: string;
  from: string;
  events: number;
  new_events: number;
  unknown_events: number;
  partial: boolean;
  artists: SoundtrackArtist[];
}
export interface SoundtrackData {
  revision: number;
  options: SoundtrackOptions;
  bounds: SoundtrackBounds;
  events: number;
  unknown_events: number;
  steps: SoundtrackStep[];
}
export interface SoundtrackPreview {
  id: string;
  expires_at: string;
  data: SoundtrackData;
}
export interface SoundtrackJob {
  id: string;
  preview_id: string;
  status: 'rendering' | 'done' | 'failed' | 'cancelled';
  progress: number;
  error: string | null;
  expires_at: string;
}
export const soundtrackWidth = 1080;
export const soundtrackHeight = 1920;
export const soundtrackFps = 30;
export const soundtrackModeLabels: Record<SoundtrackMode, string> = {
  rolling: 'Previous 12 months',
  year: 'Calendar year',
  cumulative: 'Since the start of this period',
};
