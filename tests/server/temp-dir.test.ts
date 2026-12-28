import { afterEach, expect, test } from 'bun:test';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import { createTempDir, removeTempDirs } from './fixtures/temp-dir';

afterEach(removeTempDirs);

test('createTempDir creates unique directories with the requested prefix and removeTempDirs deletes them recursively', () => {
  const first = createTempDir('spoty-temp-dir-test-');
  const second = createTempDir('spoty-temp-dir-test-');

  expect(first).not.toBe(second);
  expect(basename(first).startsWith('spoty-temp-dir-test-')).toBe(true);
  expect(basename(second).startsWith('spoty-temp-dir-test-')).toBe(true);
  expect(existsSync(first)).toBe(true);
  expect(existsSync(second)).toBe(true);

  const nested = join(first, 'nested');
  mkdirSync(nested);
  writeFileSync(join(nested, 'sample.txt'), 'synthetic-data');

  removeTempDirs();

  expect(existsSync(first)).toBe(false);
  expect(existsSync(second)).toBe(false);
  expect(() => removeTempDirs()).not.toThrow();
});

test('removeTempDirs does not change permissions on read-only directories', () => {
  if (process.getuid?.() === 0) return;
  const dir = createTempDir('spoty-temp-dir-readonly-');
  const filePath = join(dir, 'locked.txt');
  writeFileSync(filePath, 'synthetic-data');
  chmodSync(dir, 0o500);

  try {
    expect(() => removeTempDirs()).toThrow();
    expect(existsSync(dir)).toBe(true);
  } finally {
    if (existsSync(dir)) {
      chmodSync(dir, 0o700);
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('removeTempDirs succeeds when a tracked directory was already removed', () => {
  const dir = createTempDir('spoty-temp-dir-missing-');
  rmSync(dir, { recursive: true, force: true });
  expect(existsSync(dir)).toBe(false);

  expect(() => removeTempDirs()).not.toThrow();
});
