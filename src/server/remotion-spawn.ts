import { join, resolve } from 'node:path';

export interface SpawnRemotionWorkerOptions<TStdout extends 'pipe' | 'ignore'> {
  workerScript: string;
  input: string;
  output: string;
  bundle: string;
  stdout: TStdout;
}

export async function resolveRemotionBundle(
  missingMessage: string,
  bundlePath = 'dist-video',
): Promise<string> {
  const bundle = resolve(bundlePath);
  if (!(await Bun.file(join(bundle, 'index.html')).exists()))
    throw new Error(missingMessage);
  return bundle;
}

export function spawnRemotionWorker<TStdout extends 'pipe' | 'ignore'>({
  workerScript,
  input,
  output,
  bundle,
  stdout,
}: SpawnRemotionWorkerOptions<TStdout>) {
  return Bun.spawn(
    [
      process.execPath,
      '--no-env-file',
      resolve(workerScript),
      input,
      output,
      bundle,
    ],
    {
      stdin: 'ignore',
      stdout,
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
}
