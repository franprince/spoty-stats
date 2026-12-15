import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { ShareCardData } from '../../shared/share-card';

const LIMIT_MS = 60000;

/** One Chromium still in a child process, like the video export. */
export async function renderShareCard(
  data: ShareCardData,
): Promise<Uint8Array> {
  const bundle = resolve('dist-video');
  if (!(await Bun.file(join(bundle, 'index.html')).exists()))
    throw new Error('The video bundle is missing.');
  const directory = await mkdtemp(join(tmpdir(), 'share-card-'));
  try {
    const input = join(directory, 'card.json');
    const output = join(directory, 'card.jpg');
    await writeFile(input, JSON.stringify(data), { mode: 0o600 });
    const child = Bun.spawn(
      [
        process.execPath,
        '--no-env-file',
        resolve('src/server/share-card-worker.ts'),
        input,
        output,
        bundle,
      ],
      {
        stdin: 'ignore',
        stdout: 'ignore',
        stderr: 'pipe',
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          TMPDIR: process.env.TMPDIR,
          VIDEO_BROWSER_EXECUTABLE: process.env.VIDEO_BROWSER_EXECUTABLE,
          NODE_ENV: 'production',
        },
      },
    );
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, LIMIT_MS);
    try {
      const [error, code] = await Promise.all([
        new Response(child.stderr).text(),
        child.exited,
      ]);
      if (timedOut) throw new Error('Share card rendering timed out.');
      if (code !== 0)
        throw new Error(error.slice(-2000) || 'Share card rendering failed.');
    } finally {
      clearTimeout(timer);
    }
    return new Uint8Array(await readFile(output));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
