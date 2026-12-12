import type { Database } from 'bun:sqlite';
import { readState, writeState } from './database';
import {
  applyPreference,
  mats,
  styles,
  type Finish,
  type Preferences,
  type PreferenceChange,
} from '../shared/preferences';
import { input } from './auth/request';
import { json } from './routes/response';

const key = 'presentation_v1';
export function readPreferences(db: Database): Preferences {
  return JSON.parse(readState(db, key) ?? '{}');
}
function invalid(): never {
  throw new Error('Invalid display preference.');
}
function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function choice<T extends string>(list: readonly T[], value: unknown): T {
  return list.find((option) => option === value) ?? invalid();
}
function integer(value: unknown, min: number, max: number) {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
    ? value
    : invalid();
}
function finish(value: unknown): Finish {
  if (!object(value)) invalid();
  return {
    style: choice(styles, value.style),
    mat: choice(mats, value.mat),
    size: integer(value.size, 20, 32),
    pad: integer(value.pad, 0, 15),
  };
}
function parse(data: Record<string, unknown>): PreferenceChange {
  if ('artistKey' in data) {
    const { artistKey, frame, defaultFrame } = data;
    if (
      Object.keys(data).some(
        (k) => !['artistKey', 'frame', 'defaultFrame'].includes(k),
      )
    )
      invalid();
    if (
      defaultFrame !== undefined &&
      (!object(defaultFrame) || Object.keys(defaultFrame).length !== 4)
    )
      invalid();
    if (
      typeof artistKey !== 'string' ||
      !artistKey.trim() ||
      artistKey.length > 1024
    )
      invalid();
    if (frame !== null && (!object(frame) || Object.keys(frame).length !== 5))
      invalid();
    return {
      artistKey,
      frame:
        frame === null
          ? null
          : {
              ...finish(frame),
              source: choice(['Catalog', 'Initials'] as const, frame.source),
            },
      ...(defaultFrame !== undefined && { defaultFrame: finish(defaultFrame) }),
    };
  }
  if (Object.keys(data).length !== 1) invalid();
  if (typeof data.reducedMotion === 'boolean')
    return { reducedMotion: data.reducedMotion };
  if ('theme' in data)
    return { theme: choice(['light', 'dark'] as const, data.theme) };
  if (typeof data.timezone === 'string' && data.timezone.length <= 100) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: data.timezone });
    } catch {
      invalid();
    }
    return { timezone: data.timezone };
  }
  return invalid();
}
// Never replace the whole document from a client's stale copy. One update
// changes a single preference or an artist and its optional default.
export async function updatePreferences(db: Database, req: Request) {
  const change = parse(await input(req));
  db.transaction(() => {
    const next = applyPreference(readPreferences(db), change);
    writeState(db, key, JSON.stringify(next));
  })();
  return json({ saved: true });
}
