import type { Database } from 'bun:sqlite';
import { randomUUID } from 'node:crypto';
import {
  chmod,
  lstat,
  mkdir,
  readdir,
  realpath,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import type {
  SoundtrackData,
  SoundtrackPreview,
  SoundtrackJob,
} from '../shared/soundtrack';
import { listExclusions } from './exclusions';
import { buildSoundtrackPreviewSnapshot } from './soundtrack';

const lifetime = 60 * 60 * 1000;
const maxBytes = 256 * 1024 * 1024;
const owned = /^[a-f0-9-]{36}\.(json|mp4)$/;
export class VideoError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
interface RenderInput {
  input: string;
  output: string;
  signal: AbortSignal;
  progress: (value: number) => void;
}
async function render({ input, output, signal, progress }: RenderInput) {
  const bundle = resolve('dist-video');
  if (!(await Bun.file(join(bundle, 'index.html')).exists()))
    throw new Error(
      'Video renderer is missing. Run bun run build:video and retry.',
    );
  const child = Bun.spawn(
    [
      process.execPath,
      '--no-env-file',
      resolve('src/server/video-worker.ts'),
      input,
      output,
      bundle,
    ],
    {
      stdin: 'ignore',
      stdout: 'pipe',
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
  let killTimer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    child.kill('SIGTERM');
    killTimer = setTimeout(() => child.kill('SIGKILL'), 10000);
  };
  signal.addEventListener('abort', cancel, { once: true });
  if (signal.aborted) cancel();
  async function consume(stream: ReadableStream<Uint8Array>, report: boolean) {
    let buffer = '',
      tail = '';
    const decoder = new TextDecoder();
    const reader = stream.getReader();
    for (;;) {
      const { value: chunk, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(chunk, { stream: true });
      tail = (tail + buffer).slice(-4000);
      const lines = buffer.split('\n');
      buffer = lines.pop()!.slice(-4000);
      if (report)
        for (const line of lines) {
          try {
            const item = JSON.parse(line);
            if (
              typeof item.progress === 'number' &&
              Number.isFinite(item.progress)
            )
              progress(item.progress);
          } catch {
            /* Renderer diagnostic, not progress. */
          }
        }
    }
    return tail;
  }
  try {
    const [, error, code] = await Promise.all([
      consume(child.stdout, true),
      consume(child.stderr, false),
      child.exited,
    ]);
    signal.throwIfAborted();
    if (code !== 0) throw new Error(error || 'Video rendering failed.');
  } finally {
    signal.removeEventListener('abort', cancel);
    clearTimeout(killTimer);
  }
}
const remove = async (path: string) => {
  await unlink(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
};

type PreviewSnapshot = { data: SoundtrackData; exclusions: string };
type PreviewJob = {
  id: number;
  input: unknown;
  resolve: (result: PreviewSnapshot) => void;
  reject: (error: Error) => void;
};
function createPreviewWorker(
  path: string,
  timeoutMs: number,
  makeWorker = () =>
    new Worker(new URL('./soundtrack-preview-worker.ts', import.meta.url).href),
) {
  let worker: Worker | undefined;
  let active: PreviewJob | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const queue: PreviewJob[] = [];
  let nextId = 0;
  let closed = false;
  function reset() {
    const previous = worker;
    worker = undefined;
    void previous?.terminate();
  }
  function finish(error?: Error, result?: PreviewSnapshot) {
    clearTimeout(timer);
    timer = undefined;
    const job = active;
    active = undefined;
    if (job) {
      if (error) job.reject(error);
      else job.resolve(result!);
    }
    start();
  }
  function start() {
    if (active || closed || !queue.length) return;
    active = queue.shift()!;
    try {
      if (!worker) {
        worker = makeWorker();
        const current = worker;
        worker.onmessage = (
          event: MessageEvent<{
            id: number;
            result?: PreviewSnapshot;
            error?: string;
            status?: number;
          }>,
        ) => {
          if (worker !== current || active?.id !== event.data.id) return;
          if (event.data.error) {
            const status = event.data.status === 400 ? 400 : 503;
            if (status !== 400) reset();
            finish(new VideoError(event.data.error, status));
          } else finish(undefined, event.data.result);
        };
        worker.addEventListener('close', () => {
          if (worker !== current) return;
          reset();
          finish(
            new VideoError(
              'Soundtrack preview worker stopped. Retry shortly.',
              503,
            ),
          );
        });
        worker.onerror = (event) => {
          event.preventDefault();
          if (worker !== current) return;
          reset();
          finish(
            new VideoError(
              'Soundtrack preview worker stopped. Retry shortly.',
              503,
            ),
          );
        };
      }
      timer = setTimeout(() => {
        reset();
        finish(
          new VideoError('Soundtrack preview timed out. Retry shortly.', 503),
        );
      }, timeoutMs);
      worker.postMessage({ id: active.id, path, input: active.input });
    } catch {
      reset();
      finish(
        new VideoError(
          'Soundtrack preview worker could not start. Retry shortly.',
          503,
        ),
      );
    }
  }
  return {
    compute(input: unknown): Promise<PreviewSnapshot> {
      return new Promise((resolve, reject) => {
        if (closed) {
          reject(new VideoError('Video renderer is stopping.', 503));
          return;
        }
        if (active && queue.length >= 8) {
          reject(
            new VideoError('Soundtrack preview is busy. Retry shortly.', 503),
          );
          return;
        }
        queue.push({ id: ++nextId, input, resolve, reject });
        start();
      });
    },
    close() {
      closed = true;
      clearTimeout(timer);
      timer = undefined;
      reset();
      const jobs = [...queue.splice(0), ...(active ? [active] : [])];
      active = undefined;
      for (const job of jobs)
        job.reject(new VideoError('Video renderer is stopping.', 503));
    },
  };
}

/** Operational files contain frozen aggregates only, expire, and never enter archive backups. */
export async function createVideos(
  db: Database,
  databasePath: string,
  settings: {
    render?: typeof render;
    lifetime?: number;
    timeout?: number;
    previewTimeout?: number;
    makePreviewWorker?: () => Worker;
  } = {},
) {
  const previewWorker =
    databasePath && databasePath !== ':memory:'
      ? createPreviewWorker(
          databasePath,
          settings.previewTimeout ?? 120000,
          settings.makePreviewWorker,
        )
      : undefined;
  const directory = join(
    dirname(await realpath(databasePath)),
    'soundtrack-videos',
  );
  await mkdir(directory, { recursive: true, mode: 0o700 });
  if ((await lstat(directory)).isSymbolicLink())
    throw new Error('Video directory cannot be a symbolic link.');
  await chmod(directory, 0o700);
  for (const file of await readdir(directory))
    if (owned.test(file)) await remove(join(directory, file));
  const previews = new Map<
    string,
    { preview: SoundtrackPreview; exclusions: string }
  >();
  const jobs = new Map<
    string,
    {
      public: SoundtrackJob;
      controller: AbortController;
      settled: boolean;
      promise?: Promise<void>;
    }
  >();
  const path = (id: string, extension: string) =>
    join(directory, `${id}.${extension}`);
  const expires = () =>
    new Date(Date.now() + (settings.lifetime ?? lifetime)).toISOString();
  let closed = false;
  async function discard(id: string) {
    await remove(path(id, 'json'));
    await remove(path(id, 'mp4'));
  }
  async function sweep() {
    for (const [id, preview] of previews)
      if (Date.parse(preview.preview.expires_at) <= Date.now())
        previews.delete(id);
    for (const [id, job] of jobs)
      if (
        job.public.status !== 'rendering' &&
        Date.parse(job.public.expires_at) <= Date.now()
      ) {
        jobs.delete(id);
        await job.promise;
        await discard(id);
      }
  }
  const timer = setInterval(() => void sweep().catch(() => {}), 60000);
  timer.unref();
  const get = (id: string) => {
    const job = jobs.get(id);
    if (!job || Date.parse(job.public.expires_at) <= Date.now())
      throw new VideoError(
        'Video expired. Create a new preview and export.',
        410,
      );
    return job;
  };
  return {
    list() {
      return [...jobs.values()]
        .filter((job) => Date.parse(job.public.expires_at) > Date.now())
        .reverse()
        .map((job) => ({ ...job.public }));
    },
    async preview(input: unknown): Promise<SoundtrackPreview> {
      if (closed) throw new VideoError('Video renderer is stopping.', 503);
      await sweep();
      const { data, exclusions } = previewWorker
        ? await previewWorker.compute(input)
        : buildSoundtrackPreviewSnapshot(db, input);
      if (closed) throw new VideoError('Video renderer is stopping.', 503);
      if (JSON.stringify(data).length > 8 * 1024 * 1024)
        throw new VideoError(
          'This period contains too much data. Choose a shorter period.',
        );
      while (previews.size >= 3) previews.delete(previews.keys().next().value!);
      const result = { id: randomUUID(), expires_at: expires(), data };
      previews.set(result.id, {
        preview: result,
        exclusions,
      });
      return result;
    },
    async start(id: unknown): Promise<SoundtrackJob> {
      if (closed) throw new VideoError('Video renderer is stopping.', 503);
      // Reserve synchronously before any filesystem await, so concurrent requests cannot start two renders.
      if ([...jobs.values()].some((job) => !job.settled))
        throw new VideoError(
          'A video is already rendering. Wait or cancel it first.',
          409,
        );
      const saved = typeof id === 'string' ? previews.get(id) : undefined;
      const preview = saved?.preview;
      if (!preview || Date.parse(preview.expires_at) <= Date.now())
        throw new VideoError(
          'Preview expired. Update the preview before exporting.',
          410,
        );
      if (saved!.exclusions !== JSON.stringify(listExclusions(db)))
        throw new VideoError(
          'Exclusions changed. Update the preview before exporting.',
          409,
        );
      const job = {
        public: {
          id: randomUUID(),
          preview_id: preview.id,
          status: 'rendering',
          progress: 0,
          error: null,
          expires_at: expires(),
          bytes: null,
        } as SoundtrackJob,
        controller: new AbortController(),
        settled: false,
        promise: undefined as Promise<void> | undefined,
      };
      jobs.set(job.public.id, job);
      job.promise = (async () => {
        const id = job.public.id;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        let monitor: ReturnType<typeof setInterval> | undefined;
        try {
          while (jobs.size > 2) {
            const oldest = [...jobs].find(
              ([, item]) => item !== job && item.public.status !== 'rendering',
            )!;
            jobs.delete(oldest[0]);
            await oldest[1].promise;
            await discard(oldest[0]);
          }
          await writeFile(path(id, 'json'), JSON.stringify(preview.data), {
            flag: 'wx',
            mode: 0o600,
          });
          await writeFile(path(id, 'mp4'), '', { flag: 'wx', mode: 0o600 });
          timeout = setTimeout(
            () =>
              job.controller.abort(
                new Error('Rendering took too long. Try a shorter video.'),
              ),
            settings.timeout ?? 10 * 60000,
          );
          monitor = setInterval(
            () =>
              void lstat(path(id, 'mp4'))
                .then((file) => {
                  if (file.size > maxBytes)
                    job.controller.abort(
                      new Error('Video exceeded 256 MiB. Try a shorter video.'),
                    );
                })
                .catch(() => {}),
            1000,
          );
          await (settings.render ?? render)({
            input: path(id, 'json'),
            output: path(id, 'mp4'),
            signal: job.controller.signal,
            progress(value) {
              job.public.progress = Math.max(
                job.public.progress,
                Math.min(0.99, Math.max(0, value)),
              );
            },
          });
          job.controller.signal.throwIfAborted();
          const file = await lstat(path(id, 'mp4'));
          if (!file.isFile() || file.size <= 0 || file.size > maxBytes)
            throw new Error('Renderer produced an invalid or oversized video.');
          job.public.status = 'done';
          job.public.progress = 1;
          job.public.bytes = file.size;
          job.public.expires_at = expires();
        } catch (error) {
          if (job.public.status !== 'cancelled') {
            job.public.status = 'failed';
            job.public.error =
              error instanceof Error
                ? error.message.slice(0, 2000)
                : 'Video rendering failed.';
          }
          await remove(path(id, 'mp4'));
        } finally {
          clearTimeout(timeout);
          clearInterval(monitor);
          await remove(path(id, 'json'));
          job.settled = true;
        }
      })();
      return { ...job.public };
    },
    get(id: string) {
      return { ...get(id).public };
    },
    async cancel(id: string) {
      const job = get(id);
      if (job.public.status === 'rendering') {
        job.public.status = 'cancelled';
        job.controller.abort();
      }
      await job.promise;
      await discard(id);
      job.public.status = 'cancelled';
      job.public.bytes = null;
      return { ...job.public };
    },
    async download(id: string) {
      const job = get(id);
      if (job.public.status !== 'done')
        throw new VideoError('Video is not ready to download.', 409);
      return new Response(Bun.file(path(id, 'mp4')), {
        headers: {
          'Content-Type': 'video/mp4',
          'Content-Disposition':
            'attachment; filename="my-changing-soundtrack.mp4"',
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    },
    async close() {
      closed = true;
      clearInterval(timer);
      previewWorker?.close();
      for (const job of jobs.values()) job.controller.abort();
      await Promise.allSettled([...jobs.values()].map((job) => job.promise));
      for (const id of jobs.keys()) await discard(id);
      previews.clear();
      jobs.clear();
    },
  };
}
