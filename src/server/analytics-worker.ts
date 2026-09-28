import { Database } from 'bun:sqlite';
import { createCalculator } from './analytics-cache/calculator';
import type { Calculation } from './analytics-cache/request';

declare const self: Worker;
let calculate: ReturnType<typeof createCalculator> | undefined;
self.onmessage = async (
  event: MessageEvent<{
    id: number;
    path: string;
    request: Calculation;
    now: number;
  }>,
) => {
  const { id, path, request, now } = event.data;
  try {
    if (!calculate) {
      const db = new Database(path, { readonly: true, strict: true });
      db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=0;');
      calculate = createCalculator(db);
    }
    const result = await calculate(request, now);
    self.postMessage({ id, result }, [result.bytes.buffer as ArrayBuffer]);
  } catch {
    self.postMessage({
      id,
      error: 'Analytics calculation failed. Retry shortly.',
    });
  }
};
