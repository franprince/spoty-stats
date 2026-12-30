import type { Database } from 'bun:sqlite';
import type { EraName } from '../shared/listening-stories';
import { bumpStoriesRevision } from './database';
const validMonth = (month: unknown): month is string =>
  typeof month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
export function listEraNames(db: Database): EraName[] {
  return db
    .query<EraName, []>('SELECT * FROM listening_era_names ORDER BY month')
    .all();
}
function validate(input: unknown, restore = false): EraName {
  if (!input || typeof input !== 'object') throw new Error('Invalid era name.');
  const v = input as Record<string, unknown>;
  if (
    !validMonth(v.month) ||
    typeof v.name !== 'string' ||
    !v.name.trim() ||
    v.name.length > 100 ||
    [...v.name].some((c) => c.charCodeAt(0) < 32)
  )
    throw new Error(
      'Era names require a calendar month and 1–100 readable characters.',
    );
  if (
    restore &&
    (typeof v.updated_at !== 'string' ||
      !Number.isFinite(Date.parse(v.updated_at)))
  )
    throw new Error('Invalid saved era timestamp.');
  return {
    month: v.month,
    name: v.name.trim(),
    updated_at: restore ? String(v.updated_at) : new Date().toISOString(),
  };
}
export function saveEraName(db: Database, input: unknown) {
  const v = validate(input);
  return db.transaction(() => {
    db.query(
      'INSERT INTO listening_era_names VALUES (?,?,?) ON CONFLICT(month) DO UPDATE SET name=excluded.name,updated_at=excluded.updated_at',
    ).run(v.month, v.name, v.updated_at);
    bumpStoriesRevision(db);
    return v;
  })();
}
export function deleteEraName(db: Database, month: unknown) {
  if (!validMonth(month)) throw new Error('Invalid era month.');
  return db.transaction(() => {
    const deleted =
      db.query('DELETE FROM listening_era_names WHERE month=?').run(month)
        .changes > 0;
    if (deleted) bumpStoriesRevision(db);
    return deleted;
  })();
}
export function restoreEraNames(db: Database, input: unknown) {
  if (!Array.isArray(input)) throw new Error('Invalid era names backup.');
  const seen = new Set<string>();
  let added = 0;
  for (const raw of input) {
    const v = validate(raw, true);
    if (seen.has(v.month)) throw new Error('Duplicate era name.');
    seen.add(v.month);
    const previous = db
      .query<EraName, [string]>(
        'SELECT * FROM listening_era_names WHERE month=?',
      )
      .get(v.month);
    if (previous) {
      if (JSON.stringify(previous) !== JSON.stringify(v))
        throw new Error('Era name conflicts with this archive.');
    } else {
      db.query('INSERT INTO listening_era_names VALUES (?,?,?)').run(
        v.month,
        v.name,
        v.updated_at,
      );
      added++;
    }
  }
  return added;
}
