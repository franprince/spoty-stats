import { expect, test } from 'bun:test';
import { createWarmup } from '../../src/server/analytics-cache/warmup';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test('warming is opt-in and rejects an invalid timezone before work starts', async () => {
  let calls = 0;
  const run = async () => {
    calls++;
    return true;
  };
  const warmup = createWarmup({ run });
  await warmup.start();
  expect(warmup.status()).toEqual({
    state: 'disabled',
    total: 0,
    completed: 0,
    failed: 0,
  });
  expect(calls).toBe(0);
  expect(() => createWarmup({ timezone: 'not/a/timezone', run })).toThrow(
    'Invalid timezone',
  );
});

test('one startup pass waits for busy work and runs only the four default views in order', async () => {
  const checked = deferred(),
    started = deferred(),
    release = deferred();
  let busy = true;
  const calls: string[] = [];
  const warmup = createWarmup({
    timezone: 'America/Buenos_Aires',
    delayMs: 1,
    async run(request) {
      calls.push(request.kind + '?' + request.query);
      expect(request.timezone).toBe('America/Argentina/Buenos_Aires');
      const params = new URLSearchParams(request.query);
      expect(params.get('range')).toBe('all');
      expect(params.get('content')).toBe('music');
      expect(params.get('minimum_ms')).toBe('0');
      if (calls.length === 1) {
        started.resolve();
        await release.promise;
      }
      return true;
    },
  });
  const pass = warmup.start(() => {
    checked.resolve();
    return busy;
  });
  expect(warmup.start()).toBe(pass);
  await checked.promise;
  expect(calls).toHaveLength(0);
  busy = false;
  await started.promise;
  expect(calls).toHaveLength(1);
  release.resolve();
  await pass;
  expect(calls.map((path) => path.split('?')[0])).toEqual([
    '/api/home-timeline',
    '/api/report',
    '/api/listening-stories',
    '/api/explore/habits',
    '/api/listening-stories/favorites',
  ]);
  expect(calls[0]).toContain('view=overview');
  expect(calls[1]).not.toContain('insights=0');
  expect(calls[3]).not.toContain('insights=0');
  // The timeline Stories opens with, canonicalised like a viewer's request.
  expect(calls[4]).toContain('kind=artist');
  expect(calls[4]).toContain('metric=events');
  expect(warmup.status()).toEqual({
    state: 'complete',
    total: 5,
    completed: 5,
    failed: 0,
  });
  await warmup.start();
  expect(calls).toHaveLength(5);
});

test('failed or unretained views do not stop later warming', async () => {
  let calls = 0;
  const warmup = createWarmup({
    timezone: 'UTC',
    delayMs: 1,
    run: async () => {
      if (++calls === 1) throw new Error('temporary calculation failure');
      return calls === 2;
    },
  });
  await warmup.start();
  expect(warmup.status()).toEqual({
    state: 'partial',
    total: 5,
    completed: 1,
    failed: 4,
  });
});

test('the pass deadline ends idle waiting and close cancels active work', async () => {
  let calls = 0;
  const waiting = createWarmup({
    timezone: 'UTC',
    delayMs: 1,
    deadlineMs: 15,
    run: async () => {
      calls++;
      return true;
    },
  });
  await waiting.start(() => true);
  expect(waiting.status().state).toBe('cancelled');
  expect(calls).toBe(0);
  const started = deferred(),
    release = deferred();
  let signal: AbortSignal | undefined;
  const active = createWarmup({
    timezone: 'UTC',
    delayMs: 1,
    run: async (_request, value) => {
      calls++;
      signal = value;
      started.resolve();
      await release.promise;
      return true;
    },
  });
  const pass = active.start();
  await started.promise;
  active.close();
  expect(signal?.aborted).toBe(true);
  release.resolve();
  await pass;
  expect(active.status().state).toBe('cancelled');
  expect(active.status().completed).toBe(0);
  expect(calls).toBe(1);
});
