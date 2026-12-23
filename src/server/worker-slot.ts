export type WorkerSlotEvent<TResponse extends { id: number }> =
  | { type: 'message'; data: TResponse }
  | { type: 'stopped' }
  | { type: 'start-failed'; error: unknown };

export type WorkerSlot<
  TPayload extends { id: number },
  TResponse extends { id: number },
> = {
  isWarm(): boolean;
  isBusy(): boolean;
  run(
    payload: TPayload,
    onDone: (event: WorkerSlotEvent<TResponse>) => void,
  ): void;
  reset(): void;
};

/** Single-worker lifecycle primitive with lazy spawn, stale-event guards, and crash/close recovery. */
export function createWorkerSlot<
  TPayload extends { id: number },
  TResponse extends { id: number },
>(makeWorker: () => Worker): WorkerSlot<TPayload, TResponse> {
  let worker: Worker | undefined;
  let active:
    | { id: number; onDone: (event: WorkerSlotEvent<TResponse>) => void }
    | undefined;

  function reset() {
    const previous = worker;
    worker = undefined;
    active = undefined;
    void previous?.terminate();
  }

  function handleStop(current: Worker) {
    if (worker !== current) return;
    const job = active;
    reset();
    job?.onDone({ type: 'stopped' });
  }

  return {
    isWarm() {
      return worker !== undefined;
    },
    isBusy() {
      return active !== undefined;
    },
    run(payload, onDone) {
      if (active) throw new Error('Worker slot is already busy.');
      active = { id: payload.id, onDone };
      try {
        if (!worker) {
          const current = makeWorker();
          worker = current;
          current.onmessage = (event: MessageEvent<TResponse>) => {
            if (
              worker !== current ||
              !active ||
              !event.data ||
              active.id !== event.data.id
            )
              return;
            const job = active;
            active = undefined;
            job.onDone({ type: 'message', data: event.data });
          };
          current.addEventListener('close', () => {
            handleStop(current);
          });
          current.onerror = (event) => {
            event.preventDefault();
            handleStop(current);
          };
        }
        worker.postMessage(payload);
      } catch (error) {
        reset();
        onDone({ type: 'start-failed', error });
      }
    },
    reset,
  };
}
