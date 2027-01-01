import { setTimeout as delay } from 'node:timers/promises';
import { calculationFor, type Calculation } from './request';

type State =
  | 'disabled'
  | 'pending'
  | 'waiting'
  | 'running'
  | 'complete'
  | 'partial'
  | 'cancelled';

/** One bounded startup pass. It schedules no external requests or archive writes. */
export function createWarmup(options: {
  timezone?: string;
  homeOnly?: boolean;
  run: (request: Calculation, signal: AbortSignal) => Promise<boolean>;
  delayMs?: number;
  deadlineMs?: number;
}) {
  const requests = options.timezone
    ? [
        '/api/home-timeline',
        '/api/report',
        '/api/listening-stories',
        '/api/explore/habits',
        // The timeline Stories requests as soon as its favorites stage is shown.
        '/api/listening-stories/favorites',
      ]
        .slice(0, options.homeOnly ? 1 : undefined)
        .map((path) => {
          const url = new URL(path, 'http://analytics.local');
          url.searchParams.set('timezone', options.timezone!);
          if (path === '/api/home-timeline')
            url.searchParams.set('view', 'overview');
          return calculationFor(url)!;
        })
    : [];
  const progress = {
    state: (requests.length ? 'pending' : 'disabled') as State,
    total: requests.length,
    completed: 0,
    failed: 0,
  };
  const controller = new AbortController();
  let work: Promise<void> | undefined;
  return {
    status: () => ({ ...progress }),
    start(isBusy: () => boolean = () => false): Promise<void> {
      if (work) return work;
      if (!requests.length || controller.signal.aborted)
        return Promise.resolve();
      work = (async () => {
        const timer = setTimeout(
          () => controller.abort(),
          options.deadlineMs ?? 5 * 60000,
        );
        try {
          for (const request of requests) {
            progress.state = 'waiting';
            // Yield before every view so startup, queued user work and writers go first.
            do {
              await delay(options.delayMs ?? 250, undefined, {
                signal: controller.signal,
              });
            } while (isBusy());
            controller.signal.throwIfAborted();
            progress.state = 'running';
            try {
              const retained = await options.run(request, controller.signal);
              controller.signal.throwIfAborted();
              if (retained) progress.completed++;
              else progress.failed++;
            } catch {
              controller.signal.throwIfAborted();
              progress.failed++;
            }
          }
          progress.state = progress.failed ? 'partial' : 'complete';
        } catch {
          progress.state = controller.signal.aborted ? 'cancelled' : 'partial';
        } finally {
          clearTimeout(timer);
        }
      })();
      return work;
    },
    close() {
      controller.abort();
      if (['pending', 'waiting', 'running'].includes(progress.state))
        progress.state = 'cancelled';
    },
  };
}
