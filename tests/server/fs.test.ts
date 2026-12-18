import { afterEach, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeFileIfExists } from '../../src/server/fs';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function makeTempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'spoty-stats-fs-'));
  dirs.push(dir);
  return dir;
}

test('removeFileIfExists deletes an existing file', async () => {
  const dir = makeTempDir();
  const filePath = join(dir, 'sample.txt');
  writeFileSync(filePath, 'hello');
  expect(existsSync(filePath)).toBe(true);

  await removeFileIfExists(filePath);
  expect(existsSync(filePath)).toBe(false);
});

test('removeFileIfExists ignores ENOENT for a missing file', async () => {
  const dir = makeTempDir();
  const missingPath = join(dir, 'does-not-exist.txt');

  await expect(removeFileIfExists(missingPath)).resolves.toBeUndefined();
});

test('removeFileIfExists rethrows non-ENOENT filesystem errors', async () => {
  const dir = makeTempDir();
  const nestedDir = join(dir, 'nested');
  mkdirSync(nestedDir);

  let caught: NodeJS.ErrnoException | undefined;
  try {
    await removeFileIfExists(nestedDir);
  } catch (error) {
    caught = error as NodeJS.ErrnoException;
  }
  expect(caught).toBeDefined();
  expect(caught?.code).not.toBe('ENOENT');
  expect(existsSync(nestedDir)).toBe(true);
});
