/** Extra views of /api/explore/context; the default view has no `view` parameter. */
export const contextViews = ['starts'] as const;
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
