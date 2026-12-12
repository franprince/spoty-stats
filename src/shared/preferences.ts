export const mats = ['Ink', 'Ivory', 'Apricot', 'Lilac', 'Sea glass'] as const;
export const styles = ['Sleeve', 'Gallery', 'Bare'] as const;
export type Finish = {
  style: (typeof styles)[number];
  mat: (typeof mats)[number];
  size: number;
  pad: number;
};

export type SharedFrame = Finish & { source: 'Catalog' | 'Initials' };
export type Preferences = {
  theme?: 'light' | 'dark';
  timezone?: string;
  reducedMotion?: boolean;
  defaultFrame?: Finish;
  frames?: Record<string, SharedFrame | null>;
};
export type PreferenceChange =
  | { theme: 'light' | 'dark' }
  | { timezone: string }
  | { reducedMotion: boolean }
  | { artistKey: string; frame: SharedFrame | null; defaultFrame?: Finish };

export function applyPreference(
  current: Preferences,
  change: PreferenceChange,
): Preferences {
  if (!('artistKey' in change)) return { ...current, ...change };
  return {
    ...current,
    ...(change.defaultFrame && { defaultFrame: change.defaultFrame }),
    frames: { ...current.frames, ['artist:' + change.artistKey]: change.frame },
  };
}
