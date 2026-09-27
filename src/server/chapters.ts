import { randomUUID } from 'node:crypto';
import type { Database } from 'bun:sqlite';
import type { LifeChapter } from '../shared/explore';

const day = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
const uuid = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
    value,
  );
const timestamp = (value: unknown): value is string =>
  typeof value === 'string' &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value;

export function listChapters(db: Database): LifeChapter[] {
  return db
    .query<LifeChapter, []>(
      'SELECT * FROM life_chapters ORDER BY from_day DESC,id',
    )
    .all();
}

function validate(input: unknown, restoring = false): LifeChapter {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('Chapter must be an object.');
  const value = input as Record<string, unknown>;
  if (
    !restoring &&
    value.id !== undefined &&
    value.id !== '' &&
    !uuid(value.id)
  )
    throw new Error('Invalid chapter ID.');
  if (
    typeof value.title !== 'string' ||
    !value.title.trim() ||
    value.title.length > 100 ||
    typeof value.note !== 'string' ||
    value.note.length > 2000 ||
    !day(value.from_day) ||
    !day(value.to_day) ||
    value.from_day > value.to_day
  )
    throw new Error(
      'Chapter needs a title, valid date range and note under 2,000 characters.',
    );
  if (
    restoring &&
    (!uuid(value.id) ||
      !timestamp(value.created_at) ||
      !timestamp(value.updated_at))
  )
    throw new Error('Invalid saved chapter.');
  const now = new Date().toISOString();
  return {
    id: restoring ? String(value.id) : uuid(value.id) ? value.id : randomUUID(),
    title: value.title.trim(),
    note: value.note,
    from_day: value.from_day,
    to_day: value.to_day,
    created_at: restoring ? String(value.created_at) : now,
    updated_at: restoring ? String(value.updated_at) : now,
  };
}

export function saveChapter(db: Database, input: unknown): LifeChapter {
  const chapter = validate(input);
  const previous = db
    .query<LifeChapter, [string]>('SELECT * FROM life_chapters WHERE id=?')
    .get(chapter.id);
  if (previous) chapter.created_at = previous.created_at;
  db.query(
    `INSERT INTO life_chapters VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET title=excluded.title,note=excluded.note,
       from_day=excluded.from_day,to_day=excluded.to_day,updated_at=excluded.updated_at`,
  ).run(
    chapter.id,
    chapter.title,
    chapter.note,
    chapter.from_day,
    chapter.to_day,
    chapter.created_at,
    chapter.updated_at,
  );
  return chapter;
}

export function deleteChapter(db: Database, id: unknown): boolean {
  if (!uuid(id)) throw new Error('Invalid chapter ID.');
  return db.query('DELETE FROM life_chapters WHERE id=?').run(id).changes > 0;
}

export function restoreChapters(db: Database, input: unknown): number {
  if (!Array.isArray(input)) throw new Error('Invalid chapters in backup.');
  const seen = new Set<string>();
  let added = 0;
  for (const value of input) {
    const chapter = validate(value, true);
    if (seen.has(chapter.id)) throw new Error('Duplicate chapter in backup.');
    seen.add(chapter.id);
    const existing = db
      .query<LifeChapter, [string]>('SELECT * FROM life_chapters WHERE id=?')
      .get(chapter.id);
    if (existing) {
      if (JSON.stringify(existing) !== JSON.stringify(chapter))
        throw new Error('A chapter conflicts with this archive.');
      continue;
    }
    db.query('INSERT INTO life_chapters VALUES (?,?,?,?,?,?,?)').run(
      chapter.id,
      chapter.title,
      chapter.note,
      chapter.from_day,
      chapter.to_day,
      chapter.created_at,
      chapter.updated_at,
    );
    added++;
  }
  return added;
}
