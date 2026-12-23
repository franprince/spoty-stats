import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import type { ShareCardData } from '../../shared/share-card';
import { resolveRemotionBundle, spawnRemotionWorker } from '../remotion-spawn';

const LIMIT_MS = 60000;
const CARD_ID_VERSION = 'share-card-v1';

/** Deterministic 32-hex identifier for a share card's content and design bundle. */
export function shareCardId(data: ShareCardData, fingerprint = ''): string {
  const canonical: ShareCardData = {
    hours: data.hours,
    events: data.events,
    months: data.months,
    since: data.since,
    leaders: data.leaders.map(({ name, image }) => ({ name, image })),
  };
  return createHash('sha256')
    .update(CARD_ID_VERSION)
    .update('\0')
    .update(fingerprint)
    .update('\0')
    .update(JSON.stringify(canonical))
    .digest('hex')
    .slice(0, 32);
}

/** Stable fingerprint of the packaged Remotion card bundle, ignoring mtime-sensitive HTML and sourcemaps. */
export async function shareCardFingerprint(
  bundlePath = 'dist-video',
): Promise<string | undefined> {
  const bundle = resolve(bundlePath);
  const indexPath = join(bundle, 'index.html');
  if (!(await Bun.file(indexPath).exists())) return undefined;

  const files: string[] = [];
  async function walk(directory: string) {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const full = join(directory, entry.name);
      const rel = relative(bundle, full).split(sep).join('/');
      if (entry.isDirectory()) {
        if (rel === 'public') continue;
        await walk(full);
      } else if (entry.isFile()) {
        if (
          rel === 'index.html' ||
          rel === 'favicon.ico' ||
          entry.name.endsWith('.map')
        )
          continue;
        files.push(full);
      }
    }
  }
  await walk(bundle);
  if (files.length === 0) files.push(indexPath);
  files.sort((a, b) =>
    relative(bundle, a)
      .split(sep)
      .join('/')
      .localeCompare(relative(bundle, b).split(sep).join('/')),
  );

  const hash = createHash('sha256');
  for (const full of files) {
    hash.update(relative(bundle, full).split(sep).join('/'));
    hash.update('\0');
    hash.update(await readFile(full));
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 32);
}

export interface RenderedShareCard {
  image: Uint8Array;
  degraded?: boolean;
}

export function parseShareCardWorkerOutput(stdout: string): {
  degraded: boolean;
} {
  const lines = stdout.trim().split(/\r?\n/).reverse();
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const parsed = JSON.parse(line) as { degraded?: unknown };
      if (typeof parsed.degraded === 'boolean')
        return { degraded: parsed.degraded };
    } catch {
      // Ignore unrelated stdout lines.
    }
  }
  return { degraded: true };
}

/** One Chromium still in a child process, like the video export. */
export async function renderShareCard(
  data: ShareCardData,
): Promise<RenderedShareCard> {
  const bundle = await resolveRemotionBundle('The video bundle is missing.');
  const directory = await mkdtemp(join(tmpdir(), 'share-card-'));
  try {
    const input = join(directory, 'card.json');
    const output = join(directory, 'card.jpg');
    await writeFile(input, JSON.stringify(data), { mode: 0o600 });
    const child = spawnRemotionWorker({
      workerScript: 'src/server/share-card-worker.ts',
      input,
      output,
      bundle,
      stdout: 'pipe',
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, LIMIT_MS);
    let stdout = '';
    try {
      const [out, error, code] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);
      stdout = out;
      if (timedOut) throw new Error('Share card rendering timed out.');
      if (code !== 0)
        throw new Error(error.slice(-2000) || 'Share card rendering failed.');
    } finally {
      clearTimeout(timer);
    }
    const { degraded } = parseShareCardWorkerOutput(stdout);
    return {
      image: new Uint8Array(await readFile(output)),
      degraded,
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
