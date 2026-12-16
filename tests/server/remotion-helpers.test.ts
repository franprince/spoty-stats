import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  resolveRemotionBundle,
  spawnRemotionWorker,
} from '../../src/server/remotion-spawn';
import {
  runRemotionWorker,
  type RemotionWorkerDeps,
} from '../../src/server/remotion-worker';

const directories: string[] = [];

afterEach(() => {
  for (const dir of directories.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function makeTempDir(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  directories.push(dir);
  return dir;
}

test('resolveRemotionBundle returns resolved path when index.html exists and throws custom message when missing', async () => {
  const dir = makeTempDir('spotystats-bundle-test-');
  await expect(
    resolveRemotionBundle('Custom missing bundle message.', dir),
  ).rejects.toThrow('Custom missing bundle message.');

  writeFileSync(join(dir, 'index.html'), '<!doctype html>');
  await expect(
    resolveRemotionBundle('Custom missing bundle message.', dir),
  ).resolves.toBe(resolve(dir));
});

test('spawnRemotionWorker forwards argv, enforces 5-key env allowlist, and respects stdout mode', async () => {
  const dir = makeTempDir('spotystats-spawn-test-');
  const script = join(dir, 'echo-worker.ts');
  const input = join(dir, 'in.json');
  const output = join(dir, 'out.mp4');
  const bundle = join(dir, 'bundle');
  writeFileSync(
    script,
    [
      'console.log(JSON.stringify({ argv: process.argv.slice(2), env: process.env }));',
      'console.error("stderr-ok");',
    ].join('\n'),
  );

  const prevSecret = process.env.SPOTY_TEST_SECRET;
  const prevBrowser = process.env.VIDEO_BROWSER_EXECUTABLE;
  process.env.SPOTY_TEST_SECRET = 'do-not-leak';
  process.env.VIDEO_BROWSER_EXECUTABLE = '/usr/bin/fake-chrome';
  try {
    const piped = spawnRemotionWorker({
      workerScript: script,
      input,
      output,
      bundle,
      stdout: 'pipe',
    });
    const [stdoutText, stderrText, exitCode] = await Promise.all([
      new Response(piped.stdout).text(),
      new Response(piped.stderr).text(),
      piped.exited,
    ]);
    expect(exitCode).toBe(0);
    expect(stderrText.trim()).toBe('stderr-ok');
    const payload = JSON.parse(stdoutText.trim()) as {
      argv: string[];
      env: Record<string, string | undefined>;
    };
    expect(payload.argv).toEqual([input, output, bundle]);
    expect(payload.env.SPOTY_TEST_SECRET).toBeUndefined();
    expect(payload.env.VIDEO_BROWSER_EXECUTABLE).toBe('/usr/bin/fake-chrome');
    expect(payload.env.NODE_ENV).toBe('production');
    expect(
      Object.keys(payload.env).every((key) =>
        [
          'PATH',
          'HOME',
          'TMPDIR',
          'VIDEO_BROWSER_EXECUTABLE',
          'NODE_ENV',
        ].includes(key),
      ),
    ).toBe(true);

    const ignored = spawnRemotionWorker({
      workerScript: script,
      input,
      output,
      bundle,
      stdout: 'ignore',
    });
    expect(ignored.stdout).toBeUndefined();
    const [ignoredStderr, ignoredCode] = await Promise.all([
      new Response(ignored.stderr).text(),
      ignored.exited,
    ]);
    expect(ignoredCode).toBe(0);
    expect(ignoredStderr.trim()).toBe('stderr-ok');
  } finally {
    if (prevSecret === undefined) delete process.env.SPOTY_TEST_SECRET;
    else process.env.SPOTY_TEST_SECRET = prevSecret;
    if (prevBrowser === undefined) delete process.env.VIDEO_BROWSER_EXECUTABLE;
    else process.env.VIDEO_BROWSER_EXECUTABLE = prevBrowser;
  }
});

test('runRemotionWorker opens browser, selects composition, renders, closes silently, and exits 0', async () => {
  const events: string[] = [];
  const fakeBrowser = {
    close: async (opts: { silent: boolean }) => {
      events.push(`close:${opts.silent}`);
    },
  } as unknown as Awaited<
    ReturnType<NonNullable<RemotionWorkerDeps['openBrowser']>>
  >;
  const fakeComposition = { id: 'ShareCard' } as unknown as Awaited<
    ReturnType<NonNullable<RemotionWorkerDeps['selectComposition']>>
  >;
  const signals: string[] = [];
  let exitCode: number | undefined;

  await runRemotionWorker<{ title: string }>(
    {
      compositionId: 'ShareCard',
      fallbackError: 'Share card rendering failed.',
      async render({
        browser,
        composition,
        serveUrl,
        inputProps,
        output,
        cancelSignal,
      }) {
        expect(browser).toBe(fakeBrowser);
        expect(composition).toBe(fakeComposition);
        expect(serveUrl).toBe('/tmp/bundle');
        expect(inputProps).toEqual({ data: { title: 'Hello' } });
        expect(output).toBe('/tmp/out.jpg');
        expect(cancelSignal).toBeUndefined();
        events.push('render');
      },
    },
    {
      argv: ['/tmp/in.json', '/tmp/out.jpg', '/tmp/bundle'],
      browserExecutable: '/usr/bin/chrome',
      readInput: async (path) => {
        expect(path).toBe('/tmp/in.json');
        events.push('read');
        return { title: 'Hello' };
      },
      openBrowser: (async (type, opts) => {
        expect(type).toBe('chrome');
        expect(opts).toEqual({
          browserExecutable: '/usr/bin/chrome',
          logLevel: 'error',
        });
        events.push('open');
        return fakeBrowser;
      }) as RemotionWorkerDeps['openBrowser'],
      selectComposition: (async (opts) => {
        expect(opts).toEqual({
          serveUrl: '/tmp/bundle',
          id: 'ShareCard',
          inputProps: { data: { title: 'Hello' } },
          puppeteerInstance: fakeBrowser,
          logLevel: 'error',
        });
        events.push('select');
        return fakeComposition;
      }) as RemotionWorkerDeps['selectComposition'],
      onSignal: (signal) => {
        signals.push(signal);
      },
      logError: () => {
        throw new Error('logError should not be called');
      },
      exit: (code) => {
        exitCode = code;
      },
    },
  );

  expect(signals).toEqual([]);
  expect(events).toEqual(['read', 'open', 'select', 'render', 'close:true']);
  expect(exitCode).toBe(0);
});

test('runRemotionWorker registers SIGTERM/SIGINT cancel handlers only when cancellable is true', async () => {
  const registered: Array<{ signal: string; listener: () => void }> = [];
  let cancelled = false;
  const fakeCancel = () => {
    cancelled = true;
  };
  const fakeCancelSignal = (() => ({
    type: 'continue' as const,
  })) as ReturnType<
    NonNullable<RemotionWorkerDeps['makeCancelSignal']>
  >['cancelSignal'];
  const fakeBrowser = {
    close: async () => {},
  } as unknown as Awaited<
    ReturnType<NonNullable<RemotionWorkerDeps['openBrowser']>>
  >;
  const fakeComposition = { id: 'Soundtrack' } as unknown as Awaited<
    ReturnType<NonNullable<RemotionWorkerDeps['selectComposition']>>
  >;
  let exitCode: number | undefined;

  await runRemotionWorker<{ ok: boolean }>(
    {
      compositionId: 'Soundtrack',
      fallbackError: 'Video rendering failed.',
      cancellable: true,
      async render({ cancelSignal }) {
        expect(cancelSignal).toBe(fakeCancelSignal);
      },
    },
    {
      argv: ['/tmp/in.json', '/tmp/out.mp4', '/tmp/bundle'],
      readInput: async () => ({ ok: true }),
      openBrowser: (async () =>
        fakeBrowser) as RemotionWorkerDeps['openBrowser'],
      selectComposition: (async () =>
        fakeComposition) as RemotionWorkerDeps['selectComposition'],
      makeCancelSignal: () => ({
        cancel: fakeCancel,
        cancelSignal: fakeCancelSignal,
      }),
      onSignal: (signal, listener) => {
        registered.push({ signal, listener });
      },
      exit: (code) => {
        exitCode = code;
      },
    },
  );

  expect(registered.map((r) => r.signal)).toEqual(['SIGTERM', 'SIGINT']);
  expect(registered[0]?.listener).toBe(fakeCancel);
  expect(registered[1]?.listener).toBe(fakeCancel);
  registered[0]?.listener();
  expect(cancelled).toBe(true);
  expect(exitCode).toBe(0);
});

test('runRemotionWorker logs Error message or fallback error, closes browser silently, and exits 1', async () => {
  const closeCalls: Array<{ silent: boolean }> = [];
  const fakeBrowser = {
    close: async (opts: { silent: boolean }) => {
      closeCalls.push(opts);
    },
  } as unknown as Awaited<
    ReturnType<NonNullable<RemotionWorkerDeps['openBrowser']>>
  >;
  const fakeComposition = { id: 'Soundtrack' } as unknown as Awaited<
    ReturnType<NonNullable<RemotionWorkerDeps['selectComposition']>>
  >;

  const logged: string[] = [];
  const codes: number[] = [];

  // Error instance thrown during render
  await runRemotionWorker(
    {
      compositionId: 'Soundtrack',
      fallbackError: 'Video rendering failed.',
      async render() {
        throw new Error('Render boom');
      },
    },
    {
      argv: ['in', 'out', 'bundle'],
      readInput: async () => ({}),
      openBrowser: (async () =>
        fakeBrowser) as RemotionWorkerDeps['openBrowser'],
      selectComposition: (async () =>
        fakeComposition) as RemotionWorkerDeps['selectComposition'],
      logError: (msg) => logged.push(msg),
      exit: (code) => codes.push(code),
    },
  );

  // Non-Error thrown during render
  await runRemotionWorker(
    {
      compositionId: 'ShareCard',
      fallbackError: 'Share card rendering failed.',
      async render() {
        throw 'string-failure';
      },
    },
    {
      argv: ['in', 'out', 'bundle'],
      readInput: async () => ({}),
      openBrowser: (async () =>
        fakeBrowser) as RemotionWorkerDeps['openBrowser'],
      selectComposition: (async () =>
        fakeComposition) as RemotionWorkerDeps['selectComposition'],
      logError: (msg) => logged.push(msg),
      exit: (code) => codes.push(code),
    },
  );

  // Failure in openBrowser before browser is assigned
  await runRemotionWorker(
    {
      compositionId: 'ShareCard',
      fallbackError: 'Share card rendering failed.',
      async render() {},
    },
    {
      argv: ['in', 'out', 'bundle'],
      readInput: async () => ({}),
      openBrowser: (async () => {
        throw new Error('Browser launch failed');
      }) as RemotionWorkerDeps['openBrowser'],
      logError: (msg) => logged.push(msg),
      exit: (code) => codes.push(code),
    },
  );

  expect(logged).toEqual([
    'Render boom',
    'Share card rendering failed.',
    'Browser launch failed',
  ]);
  expect(codes).toEqual([1, 1, 1]);
  expect(closeCalls).toEqual([{ silent: true }, { silent: true }]);
});

test('parent server modules do not import @remotion/renderer', () => {
  for (const relativePath of [
    'src/server/remotion-spawn.ts',
    'src/server/videos.ts',
    'src/server/public-page/card.ts',
  ]) {
    const source = readFileSync(resolve(relativePath), 'utf8');
    expect(source).not.toContain('@remotion/renderer');
  }
});
