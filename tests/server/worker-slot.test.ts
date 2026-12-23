import { expect, test } from 'bun:test';
import {
  createWorkerSlot,
  type WorkerSlotEvent,
} from '../../src/server/worker-slot';

type TestRequest = { id: number; value: string };
type TestResponse = {
  id: number;
  result?: string;
  error?: string;
  status?: number;
};

function createFakeWorker(options: { throwOnPost?: boolean } = {}) {
  const posted: TestRequest[] = [];
  const closeListeners: (() => void)[] = [];
  let terminated = 0;

  const worker = {
    onmessage: null as ((event: MessageEvent<TestResponse>) => void) | null,
    onerror: null as ((event: { preventDefault(): void }) => void) | null,
    addEventListener(type: string, listener: () => void) {
      if (type === 'close') closeListeners.push(listener);
    },
    postMessage(message: TestRequest) {
      if (options.throwOnPost) throw new Error('postMessage failed');
      posted.push(message);
    },
    terminate() {
      terminated++;
    },
  };

  return {
    worker: worker as unknown as Worker,
    posted,
    terminatedCount: () => terminated,
    reply(data: TestResponse) {
      worker.onmessage?.({ data } as MessageEvent<TestResponse>);
    },
    emitError() {
      let prevented = false;
      worker.onerror?.({
        preventDefault() {
          prevented = true;
        },
      });
      return prevented;
    },
    emitClose() {
      for (const listener of [...closeListeners]) listener();
    },
  };
}

test('lazily spawns a worker on first run, tracks warm/busy state, and reuses the worker', () => {
  const fakes: ReturnType<typeof createFakeWorker>[] = [];
  const slot = createWorkerSlot<TestRequest, TestResponse>(() => {
    const fake = createFakeWorker();
    fakes.push(fake);
    return fake.worker;
  });

  expect(slot.isWarm()).toBe(false);
  expect(slot.isBusy()).toBe(false);
  expect(fakes).toHaveLength(0);

  const events: WorkerSlotEvent<TestResponse>[] = [];
  slot.run({ id: 1, value: 'first' }, (event) => events.push(event));

  expect(fakes).toHaveLength(1);
  expect(slot.isWarm()).toBe(true);
  expect(slot.isBusy()).toBe(true);
  expect(fakes[0].posted).toEqual([{ id: 1, value: 'first' }]);

  fakes[0].reply({ id: 1, result: 'ok-1' });
  expect(slot.isWarm()).toBe(true);
  expect(slot.isBusy()).toBe(false);
  expect(events).toEqual([
    { type: 'message', data: { id: 1, result: 'ok-1' } },
  ]);

  // Second run reuses the warm worker without spawning another.
  slot.run({ id: 2, value: 'second' }, (event) => events.push(event));
  expect(fakes).toHaveLength(1);
  expect(slot.isBusy()).toBe(true);
  expect(fakes[0].posted).toEqual([
    { id: 1, value: 'first' },
    { id: 2, value: 'second' },
  ]);

  // Caller can inspect an error payload and keep the worker alive (e.g. HTTP 400).
  fakes[0].reply({ id: 2, error: 'Invalid input', status: 400 });
  expect(slot.isWarm()).toBe(true);
  expect(slot.isBusy()).toBe(false);
  expect(fakes[0].terminatedCount()).toBe(0);
  expect(events[1]).toEqual({
    type: 'message',
    data: { id: 2, error: 'Invalid input', status: 400 },
  });
});

test('ignores stale messages with mismatched job IDs or from reset workers', () => {
  const fakes: ReturnType<typeof createFakeWorker>[] = [];
  const slot = createWorkerSlot<TestRequest, TestResponse>(() => {
    const fake = createFakeWorker();
    fakes.push(fake);
    return fake.worker;
  });

  const firstEvents: WorkerSlotEvent<TestResponse>[] = [];
  slot.run({ id: 10, value: 'a' }, (event) => firstEvents.push(event));

  // Mismatched job ID is ignored and slot stays busy.
  fakes[0].reply({ id: 999, result: 'wrong-id' });
  expect(firstEvents).toEqual([]);
  expect(slot.isBusy()).toBe(true);

  // Reset terminates worker 0 and clears busy/warm state.
  slot.reset();
  expect(fakes[0].terminatedCount()).toBe(1);
  expect(slot.isWarm()).toBe(false);
  expect(slot.isBusy()).toBe(false);

  // Late message from terminated worker 0 is ignored even if a new job reuses the ID.
  const secondEvents: WorkerSlotEvent<TestResponse>[] = [];
  slot.run({ id: 10, value: 'b' }, (event) => secondEvents.push(event));
  expect(fakes).toHaveLength(2);

  fakes[0].reply({ id: 10, result: 'from-old-worker' });
  expect(firstEvents).toEqual([]);
  expect(secondEvents).toEqual([]);
  expect(slot.isBusy()).toBe(true);

  fakes[1].reply({ id: 10, result: 'from-new-worker' });
  expect(secondEvents).toEqual([
    { type: 'message', data: { id: 10, result: 'from-new-worker' } },
  ]);
  expect(slot.isBusy()).toBe(false);

  // Message arriving while idle is ignored.
  fakes[1].reply({ id: 10, result: 'duplicate' });
  expect(secondEvents).toHaveLength(1);
});

test('handles onerror with preventDefault, resets the worker, and recovers on next run', () => {
  const fakes: ReturnType<typeof createFakeWorker>[] = [];
  const slot = createWorkerSlot<TestRequest, TestResponse>(() => {
    const fake = createFakeWorker();
    fakes.push(fake);
    return fake.worker;
  });

  const events: WorkerSlotEvent<TestResponse>[] = [];
  slot.run({ id: 1, value: 'crash' }, (event) => events.push(event));

  const prevented = fakes[0].emitError();
  expect(prevented).toBe(true);
  expect(fakes[0].terminatedCount()).toBe(1);
  expect(slot.isWarm()).toBe(false);
  expect(slot.isBusy()).toBe(false);
  expect(events).toEqual([{ type: 'stopped' }]);

  // Stale worker error still calls preventDefault but does not affect the new worker.
  const nextEvents: WorkerSlotEvent<TestResponse>[] = [];
  slot.run({ id: 2, value: 'recover' }, (event) => nextEvents.push(event));
  expect(fakes).toHaveLength(2);
  expect(fakes[0].emitError()).toBe(true);
  expect(nextEvents).toEqual([]);
  expect(slot.isBusy()).toBe(true);
  expect(fakes[1].terminatedCount()).toBe(0);

  fakes[1].reply({ id: 2, result: 'recovered' });
  expect(nextEvents).toEqual([
    { type: 'message', data: { id: 2, result: 'recovered' } },
  ]);

  // Idle worker error resets the warm worker without firing stale callbacks.
  expect(fakes[1].emitError()).toBe(true);
  expect(fakes[1].terminatedCount()).toBe(1);
  expect(slot.isWarm()).toBe(false);
  expect(nextEvents).toHaveLength(1);
});

test('handles close events by resetting the worker and notifying the active job', () => {
  const fakes: ReturnType<typeof createFakeWorker>[] = [];
  const slot = createWorkerSlot<TestRequest, TestResponse>(() => {
    const fake = createFakeWorker();
    fakes.push(fake);
    return fake.worker;
  });

  const events: WorkerSlotEvent<TestResponse>[] = [];
  slot.run({ id: 1, value: 'closing' }, (event) => events.push(event));

  fakes[0].emitClose();
  expect(fakes[0].terminatedCount()).toBe(1);
  expect(slot.isWarm()).toBe(false);
  expect(slot.isBusy()).toBe(false);
  expect(events).toEqual([{ type: 'stopped' }]);

  // Stale close event from old worker does not disturb a newly spawned worker.
  const nextEvents: WorkerSlotEvent<TestResponse>[] = [];
  slot.run({ id: 2, value: 'fresh' }, (event) => nextEvents.push(event));
  fakes[0].emitClose();
  expect(nextEvents).toEqual([]);
  expect(slot.isBusy()).toBe(true);
  expect(fakes[1].terminatedCount()).toBe(0);
});

test('handles spawn and postMessage throws by resetting and reporting start-failed', () => {
  let attempt = 0;
  const fakes: ReturnType<typeof createFakeWorker>[] = [];
  const slot = createWorkerSlot<TestRequest, TestResponse>(() => {
    attempt++;
    if (attempt === 1) throw new Error('spawn failed');
    const fake = createFakeWorker({ throwOnPost: attempt === 2 });
    fakes.push(fake);
    return fake.worker;
  });

  const spawnEvents: WorkerSlotEvent<TestResponse>[] = [];
  slot.run({ id: 1, value: 'spawn-err' }, (event) => spawnEvents.push(event));
  expect(slot.isWarm()).toBe(false);
  expect(slot.isBusy()).toBe(false);
  expect(spawnEvents).toHaveLength(1);
  expect(spawnEvents[0].type).toBe('start-failed');

  const postEvents: WorkerSlotEvent<TestResponse>[] = [];
  slot.run({ id: 2, value: 'post-err' }, (event) => postEvents.push(event));
  expect(fakes).toHaveLength(1);
  expect(fakes[0].terminatedCount()).toBe(1);
  expect(slot.isWarm()).toBe(false);
  expect(slot.isBusy()).toBe(false);
  expect(postEvents).toHaveLength(1);
  expect(postEvents[0].type).toBe('start-failed');

  // Subsequent run recovers cleanly on a healthy worker.
  const okEvents: WorkerSlotEvent<TestResponse>[] = [];
  slot.run({ id: 3, value: 'ok' }, (event) => okEvents.push(event));
  expect(fakes).toHaveLength(2);
  fakes[1].reply({ id: 3, result: 'done' });
  expect(okEvents).toEqual([
    { type: 'message', data: { id: 3, result: 'done' } },
  ]);
});

test('rejects concurrent run calls while the slot is busy and allows immediate reuse inside onDone', () => {
  const fakes: ReturnType<typeof createFakeWorker>[] = [];
  const slot = createWorkerSlot<TestRequest, TestResponse>(() => {
    const fake = createFakeWorker();
    fakes.push(fake);
    return fake.worker;
  });

  const results: string[] = [];
  slot.run({ id: 1, value: 'first' }, (event) => {
    if (event.type === 'message' && event.data.result) {
      results.push(event.data.result);
      slot.run({ id: 2, value: 'chained' }, (next) => {
        if (next.type === 'message' && next.data.result)
          results.push(next.data.result);
      });
    }
  });

  expect(() => slot.run({ id: 99, value: 'overlap' }, () => {})).toThrow(
    'Worker slot is already busy.',
  );

  fakes[0].reply({ id: 1, result: 'r1' });
  expect(slot.isBusy()).toBe(true);
  expect(fakes[0].posted).toEqual([
    { id: 1, value: 'first' },
    { id: 2, value: 'chained' },
  ]);

  fakes[0].reply({ id: 2, result: 'r2' });
  expect(slot.isBusy()).toBe(false);
  expect(results).toEqual(['r1', 'r2']);
});
