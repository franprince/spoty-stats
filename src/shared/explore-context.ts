/** Extra views of /api/explore/context; the default view has no `view` parameter. */
export const contextViews = ['starts', 'places'] as const;
export type ContextView = (typeof contextViews)[number];
/** The requested extra view, or '' for the default; anything else is refused. */
export function contextView(params: URLSearchParams): ContextView | '' {
  const view = params.get('view') || '';
  if (view && !(contextViews as readonly string[]).includes(view))
    throw new Error('Invalid context view.');
  return view as ContextView | '';
}

export const startKinds = ['chosen', 'continued', 'skipped', 'other'] as const;
export type StartKind = (typeof startKinds)[number];
export type StartCounts = Record<StartKind, number>;

/** A song or artist with the start reasons of its counted extended events. */
export interface StartEntity extends StartCounts {
  key: string;
  name: string;
  artist: string;
  uri: string | null;
  /** Events that supplied a start reason: the denominator of every share. */
  starts: number;
}
export interface StartLists {
  /** Songs or artists with at least one event that supplied a start reason. */
  tracked: number;
  /** Of those, how many reach the minimum sample. */
  qualifying: number;
  chosen: StartEntity[];
  continued: StartEntity[];
}
export interface ContextStarts {
  /** Counted music events in the selection, from every source. */
  selection: number;
  /** Of those, events from extended exports. */
  eligible: number;
  /** Of those, events whose export row supplied `reason_start`. */
  supplied: number;
  split: StartCounts;
  /** Every raw value by count; values beyond the cap are summed in `reasons_more`. */
  reasons: { name: string; kind: StartKind; count: number }[];
  reasons_more: { values: number; events: number };
  minimum: { songs: number; artists: number };
  songs: StartLists;
  artists: StartLists;
}

/** Plain-language headings for the six allowlisted context fields. */
export const contextFieldLabels: Record<string, string> = {
  platform: 'Devices',
  shuffle: 'Shuffle',
  offline: 'Offline listening',
  reason_start: 'How plays started',
  reason_end: 'How plays ended',
  country: 'Connection country',
};

export function contextFieldLabel(field: string): string {
  return contextFieldLabels[field] ?? field.replaceAll('_', ' ');
}

const commonReasonLabels: Record<string, string> = {
  appload: 'App opened',
  playbtn: 'Pressed play',
  clickrow: 'Selected track',
  remote: 'Remote device',
  fwdbtn: 'Skipped forward',
  backbtn: 'Skipped back',
  endplay: 'Playback ended',
  logout: 'Signed out',
  'unexpected-exit-while-paused': 'App closed while paused',
  'unexpected-exit': 'App closed unexpectedly',
  trackerror: 'Track error',
};

const startReasonLabels: Record<string, string> = {
  ...commonReasonLabels,
  trackdone: 'Previous track finished',
};

const endReasonLabels: Record<string, string> = {
  ...commonReasonLabels,
  trackdone: 'Track finished',
};

/** Own keys only, so a token such as `constructor` is not read from the prototype. */
function reasonLabel(labels: Record<string, string>, raw: string): string {
  const token = raw.trim().toLowerCase();
  return Object.hasOwn(labels, token) ? labels[token] : 'Other';
}

/** Translates a Spotify `reason_start` token into plain language; unknown tokens become Other. */
export function formatStartReason(raw: string): string {
  return reasonLabel(startReasonLabels, raw);
}

/** Translates a Spotify `reason_end` token into plain language; unknown tokens become Other. */
export function formatEndReason(raw: string): string {
  return reasonLabel(endReasonLabels, raw);
}

/** Device families in a fixed order, which is also their stacking order. */
export const platformFamilies = [
  { key: 'android', name: 'Android' },
  { key: 'ios', name: 'iOS' },
  { key: 'macos', name: 'macOS' },
  { key: 'windows', name: 'Windows' },
  { key: 'linux', name: 'Linux' },
  { key: 'web', name: 'Web player' },
  { key: 'tv', name: 'TV / console / speaker' },
  { key: 'other', name: 'Other' },
] as const;
export type PlatformFamily = (typeof platformFamilies)[number]['key'];

const platformFamilyNames: Record<PlatformFamily, string> = Object.fromEntries(
  platformFamilies.map(({ key, name }) => [key, name]),
) as Record<PlatformFamily, string>;

export function platformFamilyName(family: PlatformFamily): string {
  return platformFamilyNames[family];
}

/** A device family or connection country across the selection. */
export interface ContextSeries {
  key: string;
  name: string;
  events: number;
  /** Local days with at least one such event. */
  days: number;
  first_day: string;
  last_day: string;
}
export interface ContextMix {
  key: string;
  count: number;
}
export interface ContextMonth {
  /** Local calendar month, `YYYY-MM`. */
  month: string;
  /** Extended-export events in the month, whatever they supplied. */
  eligible: number;
  /** Non-zero counts, in the order of the matching series list. */
  devices: ContextMix[];
  places: ContextMix[];
}
export interface ContextPlaces {
  /** Counted events in the selection, from every source. */
  selection: number;
  /** Of those, events from extended exports: the denominator of both sections. */
  eligible: number;
  /** Every local month from the first to the last eligible event, gaps included. */
  months: ContextMonth[];
  devices: {
    /** Events whose export row supplied `platform`. */
    supplied: number;
    families: ContextSeries[];
    /** The most common raw platform values and the family each one counts as. */
    raw: { name: string; family: PlatformFamily; count: number }[];
    raw_more: { values: number; events: number };
  };
  places: {
    /** Events reporting a two-letter connection country other than ZZ. */
    known: number;
    /** Events carrying the export's ZZ placeholder. */
    placeholder: number;
    /** Events with no connection country at all. */
    missing: number;
    /** Events whose value is not a two-letter code. */
    unrecognized: number;
    /** By events; the `unknown` and `unrecognized` entries come last. */
    countries: ContextSeries[];
  };
}
