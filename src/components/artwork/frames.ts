import { useRef, useState } from 'react';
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
function connect() {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('music-stats-frames', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('frames');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          connection = undefined;
        };
        db.onclose = () => {
          connection = undefined;
        };
        resolve(db);
      };
    });
    connection.catch(() => {
      connection = undefined;
    });
  }
  return connection;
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
function useStored<T>(key: string, enabled = true) {
  return useQuery({
    queryKey: ['frame', key],
    queryFn: () => read<T>(key),
    staleTime: Infinity,
    retry: false,
    enabled: enabled && typeof indexedDB !== 'undefined',
  });
}
export function useArtistFrame(artistKey: string) {
  const client = useQueryClient();
  const key = 'artist:' + artistKey;
  const readOnly = useReadOnly();
  const defaults = useStored<Finish>('default', !readOnly);
  const own = useStored<ArtistFrame>(key, !!artistKey && !readOnly);
  const preferences = usePreferences();
  const source = readOnly ?? preferences?.values;
  const finish = source?.defaultFrame ?? defaults.data ?? original;
  const shared = source?.frames?.[key];
  // A local photo and crop never leave this device. Synced frames override
  // legacy finishes. An explicit reset also suppresses stale device overrides.
  const local = own.data;
  const saved: ArtistFrame =
    shared === undefined
      ? (local ?? base(finish))
      : {
          ...base(finish),
          ...local,
          ...(shared ?? finish),
          source:
            local?.source === 'Photo' ? 'Photo' : (shared?.source ?? 'Catalog'),
        };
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
    if (
      typeof indexedDB !== 'undefined' &&
      (local || edit.frame?.photo || !preferences)
    ) {
      await write(key, edit.frame, next);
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
    ready: !readOnly && !own.isLoading && !defaults.isLoading,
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
