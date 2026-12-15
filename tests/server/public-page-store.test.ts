import { afterEach, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createPublicStore,
  type Copy,
} from '../../src/server/public-page/store';

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) {
    chmodSync(directory, 0o700);
    rmSync(directory, { recursive: true, force: true });
  }
});

function freshDirectory() {
  const directory = mkdtempSync(join(tmpdir(), 'public-store-'));
  directories.push(directory);
  return directory;
}

const sampleHtml = new Uint8Array([60, 104, 49, 62, 0, 255, 10]);
const sample: Copy = {
  day: '2026-12-15',
  build: 'build-1',
  built_at: '2026-12-15T10:00:00.000Z',
  etag: `"${createHash('sha256').update(sampleHtml).digest('hex').slice(0, 32)}"`,
  html: sampleHtml,
  gzip: new Uint8Array([31, 139, 8, 0, 1, 2, 3]),
  br: new Uint8Array([27, 5, 0, 200, 100]),
  card: null,
  oldCard: null,
};
const card = { id: 'c'.repeat(32), image: new Uint8Array([255, 216, 255, 9]) };

test('missing files read as off with no token and no copy', async () => {
  const store = createPublicStore(join(freshDirectory(), 'public-page'));
  expect(await store.readSetting()).toEqual({ enabled: false, token: null });
  expect(await store.readCopy()).toBeNull();
});

test('a setting survives a new store on the same directory', async () => {
  const directory = join(freshDirectory(), 'public-page');
  await createPublicStore(directory).writeSetting({
    enabled: true,
    token: 'abcdefghijklmnopqrstuv',
  });
  expect(await createPublicStore(directory).readSetting()).toEqual({
    enabled: true,
    token: 'abcdefghijklmnopqrstuv',
  });
});

test('a copy round-trips byte for byte, with day, build, built_at and etag', async () => {
  const directory = join(freshDirectory(), 'public-page');
  await createPublicStore(directory).writeCopy(sample);
  const copy = await createPublicStore(directory).readCopy();
  expect(copy).not.toBeNull();
  expect(copy!.day).toBe(sample.day);
  expect(copy!.build).toBe(sample.build);
  expect(copy!.built_at).toBe(sample.built_at);
  expect(copy!.etag).toBe(sample.etag);
  expect(Array.from(copy!.html)).toEqual(Array.from(sample.html));
  expect(Array.from(copy!.gzip)).toEqual(Array.from(sample.gzip));
  expect(Array.from(copy!.br)).toEqual(Array.from(sample.br));
});

test('a truncated meta file reads as no copy', async () => {
  const directory = join(freshDirectory(), 'public-page');
  const store = createPublicStore(directory);
  await store.writeCopy(sample);
  writeFileSync(join(directory, 'copy.json'), '{"day":"2026-12');
  expect(await store.readCopy()).toBeNull();
});

test('html that does not match the meta etag reads as no copy', async () => {
  const directory = join(freshDirectory(), 'public-page');
  const store = createPublicStore(directory);
  await store.writeCopy(sample);
  writeFileSync(join(directory, 'copy.html'), 'other bytes');
  expect(await store.readCopy()).toBeNull();
});

test('writeSetting rejects when the directory is read-only', async () => {
  if (process.getuid?.() === 0) return;
  const directory = freshDirectory();
  chmodSync(directory, 0o500);
  const store = createPublicStore(directory);
  await expect(
    store.writeSetting({ enabled: true, token: 'abcdefghijklmnopqrstuv' }),
  ).rejects.toThrow();
});

test('a card round-trips with its name; a copy without one reads as no card', async () => {
  const directory = join(freshDirectory(), 'public-page');
  const store = createPublicStore(directory);
  await store.writeCopy({ ...sample, card });
  expect((await createPublicStore(directory).readCopy())!.card).toEqual(card);
  await store.writeCopy(sample);
  expect((await createPublicStore(directory).readCopy())!.card).toBeNull();
});

test('a copy that names a card missing on disk reads as no copy', async () => {
  const directory = join(freshDirectory(), 'public-page');
  const store = createPublicStore(directory);
  await store.writeCopy({ ...sample, card });
  rmSync(join(directory, 'card.jpg'));
  expect(await store.readCopy()).toBeNull();
});

test('clearing the copy removes the card', async () => {
  const directory = join(freshDirectory(), 'public-page');
  const store = createPublicStore(directory);
  await store.writeCopy({ ...sample, card });
  await store.clearCopy();
  expect(existsSync(join(directory, 'card.jpg'))).toBe(false);
});

test('the previous card round-trips and is dropped when a copy has none', async () => {
  const directory = join(freshDirectory(), 'public-page');
  const store = createPublicStore(directory);
  const oldCard = { id: 'd'.repeat(32), image: new Uint8Array([255, 216, 7]) };
  await store.writeCopy({ ...sample, card, oldCard });
  expect((await createPublicStore(directory).readCopy())!.oldCard).toEqual(
    oldCard,
  );
  await store.writeCopy({ ...sample, card });
  expect((await createPublicStore(directory).readCopy())!.oldCard).toBeNull();
  expect(existsSync(join(directory, 'card-old.jpg'))).toBe(false);
});
