import { chmodSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tempDirs: string[] = [];

export function createTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/**
 * Recursively removes every tracked temporary directory. Each test file
 * registers `afterEach(removeTempDirs)` itself: `bun test` shares one module
 * cache across files, so a hook registered here would only run for the first
 * file that imports this module.
 */
export function removeTempDirs() {
  for (const dir of tempDirs.splice(0)) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EACCES' && code !== 'EPERM') throw error;
      chmodSync(dir, 0o700);
      rmSync(dir, { recursive: true, force: true });
    }
  }
}
