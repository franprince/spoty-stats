import { createContext, useContext, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { usePreferences } from '../../preferences';
import { useReadOnly } from '../../read-only';
import type { Finish } from '../../shared/preferences';
export { mats, styles, type Finish } from '../../shared/preferences';
export type ArtistFrame = Finish & {
  source: 'Catalog' | 'Initials' | 'Photo';
  photo?: Blob;
  fill: boolean;
  zoom: number;
  x: number;
  y: number;
};
export type ArtistFramesContextValue = {
  keys: ReadonlySet<string> | undefined;
  defaultFinish: Finish | null | undefined;
  readOnly: boolean;
};
export const ArtistFramesContext =
  createContext<ArtistFramesContextValue | null>(null);
export const useArtistFramesContext = () => useContext(ArtistFramesContext);
export const center = { fill: false, zoom: 100, x: 50, y: 50 };
export const original: Finish = {
  style: 'Sleeve',
  mat: 'Ivory',
  size: 28,
  pad: 7,
};
const base = (finish: Finish): ArtistFrame => ({
  ...finish,
  source: 'Catalog',
  ...center,
});

// Keep local files out of the catalog and exports. One IndexedDB transaction
// commits the photo, its framing and (optionally) the default finish together.
let connection: Promise<IDBDatabase> | undefined;
let connectionFactory: IDBFactory | undefined;
function connect() {
  if (!connection || connectionFactory !== indexedDB) {
    connectionFactory = indexedDB;
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('music-stats-frames', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('frames');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          connection = undefined;
          connectionFactory = undefined;
        };
        db.onclose = () => {
          connection = undefined;
          connectionFactory = undefined;
        };
        resolve(db);
      };
    });
    connection.catch(() => {
      connection = undefined;
      connectionFactory = undefined;
    });
  }
  return connection;
}
async function readKeys(): Promise<Set<string>> {
  const db = await connect();
  return new Promise((resolve, reject) => {
    const req = db.transaction('frames').objectStore('frames').getAllKeys();
    req.onsuccess = () =>
      resolve(
        new Set(req.result.filter((k): k is string => typeof k === 'string')),
      );
    req.onerror = () => reject(req.error);
  });
}
async function read<T>(key: string): Promise<T | null> {
  const db = await connect();
  return new Promise((resolve, reject) => {
    const req = db.transaction('frames').objectStore('frames').get(key);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error);
  });
}
async function write(key: string, frame: ArtistFrame | null, finish?: Finish) {
  const db = await connect();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('frames', 'readwrite'),
      store = tx.objectStore('frames');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    if (frame) store.put(frame, key);
    else store.delete(key);
    if (finish) store.put(finish, 'default');
  });
}
export function useFrameKeys(enabled: boolean) {
  return useQuery({
    queryKey: ['frame-keys'],
    queryFn: readKeys,
    staleTime: Infinity,
    retry: false,
    enabled: enabled && typeof indexedDB !== 'undefined',
  });
}
export function useStored<T>(key: string, enabled = true) {
  return useQuery({
    queryKey: ['frame', key],
    queryFn: () => read<T>(key),
    staleTime: Infinity,
    retry: false,
    enabled: enabled && typeof indexedDB !== 'undefined',
  });
}
export function resolveArtistFrame({
  key,
  readOnly,
  preferences,
  defaultFinish,
  local,
}: {
  key: string;
  readOnly: ReturnType<typeof useReadOnly>;
  preferences: ReturnType<typeof usePreferences>;
  defaultFinish: Finish | null | undefined;
  local: ArtistFrame | null | undefined;
}): ArtistFrame {
  const source = readOnly ?? preferences?.values;
  const finish =
    source?.defaultFrame ?? (readOnly ? undefined : defaultFinish) ?? original;
  const shared = source?.frames?.[key];
  // A local photo and crop never leave this device. Synced frames override
  // legacy finishes. An explicit reset also suppresses stale device overrides.
  const effectiveLocal = readOnly ? undefined : local;
  return shared === undefined
    ? (effectiveLocal ?? base(finish))
    : {
        ...base(finish),
        ...effectiveLocal,
        ...(shared ?? finish),
        source:
          effectiveLocal?.source === 'Photo'
            ? 'Photo'
            : (shared?.source ?? 'Catalog'),
      };
}
function useResolvedArtistFrame(artistKey: string, useKeyIndex: boolean) {
  const key = 'artist:' + artistKey;
  const readOnly = useReadOnly();
  const keys = useFrameKeys(useKeyIndex && !readOnly);
  const hasDefault = !useKeyIndex || Boolean(keys.data?.has('default'));
  const hasOwn =
    Boolean(artistKey) && (!useKeyIndex || Boolean(keys.data?.has(key)));
  const defaults = useStored<Finish>('default', !readOnly && hasDefault);
  const own = useStored<ArtistFrame>(key, !readOnly && hasOwn);
  const preferences = usePreferences();
  const source = readOnly ?? preferences?.values;
  const finish =
    source?.defaultFrame ?? (readOnly ? undefined : defaults.data) ?? original;
  const local = own.data;
  const saved = resolveArtistFrame({
    key,
    readOnly,
    preferences,
    defaultFinish: defaults.data,
    local,
  });
  return {
    key,
    readOnly,
    preferences,
    finish,
    local,
    saved,
    ready:
      !readOnly &&
      (!useKeyIndex || !keys.isLoading) &&
      !own.isLoading &&
      !defaults.isLoading,
  };
}
export function useArtistFrameValue(artistKey: string): ArtistFrame {
  return useResolvedArtistFrame(artistKey, true).saved;
}
export function useArtistFrame(artistKey: string) {
  const client = useQueryClient();
  const { key, readOnly, preferences, finish, local, saved, ready } =
    useResolvedArtistFrame(artistKey, false);
  const [edit, setEdit] = useState<{
    key: string;
    frame: ArtistFrame | null;
  } | null>(null);
  // The last edit queued by update(), which may not have rendered yet.
  const queued = useRef<typeof edit>(null);
  if (edit && edit.key !== key) setEdit(null);
  const editing = !readOnly && edit?.key === key;
  const pendingReset = editing && edit?.frame === null;
  const frame = editing ? (edit.frame ?? base(finish)) : saved;
  const update = (patch: Partial<ArtistFrame>) => {
    if (readOnly) return;
    // Only skip against the rendered frame when no newer edit is waiting.
    if (!pendingReset && (!queued.current || queued.current === edit)) {
      const keys = Object.keys(patch) as (keyof ArtistFrame)[];
      if (keys.every((field) => Object.is(frame[field], patch[field]))) return;
    }
    const next = { key, frame: { ...frame, ...patch } };
    queued.current = next;
    setEdit(next);
  };
  const save = async (makeDefault: boolean) => {
    if (readOnly || !edit || !editing) return;
    const { style, mat, size, pad } = frame;
    const next = makeDefault ? { style, mat, size, pad } : undefined;
    let wroteLocal = false;
    if (
      typeof indexedDB !== 'undefined' &&
      (local || edit.frame?.photo || !preferences)
    ) {
      await write(key, edit.frame, next);
      wroteLocal = true;
    } else if (!preferences || edit.frame?.photo)
      throw new Error('Local photo storage is unavailable.');
    if (preferences)
      await preferences.save({
        artistKey,
        frame: edit.frame
          ? {
              style,
              mat,
              size,
              pad,
              source: frame.source === 'Initials' ? 'Initials' : 'Catalog',
            }
          : null,
        defaultFrame: next,
      });
    if (wroteLocal) {
      client.setQueryData<Set<string>>(['frame-keys'], (prev) => {
        if (!prev) return prev;
        const updated = new Set(prev);
        if (edit.frame) updated.add(key);
        else updated.delete(key);
        if (next) updated.add('default');
        return updated;
      });
    }
    if (next) client.setQueryData(['frame', 'default'], next);
    client.setQueryData(['frame', key], edit.frame);
    setEdit(null);
  };
  return {
    frame,
    editing,
    pendingReset,
    update,
    save,
    ready,
    open: () => {
      if (!readOnly) setEdit({ key, frame: saved });
    },
    cancel: () => setEdit(null),
    reset: () => {
      if (!readOnly) setEdit({ key, frame: null });
    },
  };
}
export type FrameControl = ReturnType<typeof useArtistFrame>;
