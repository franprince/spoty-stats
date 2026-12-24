import { randomBytes } from 'node:crypto';
import type { Database } from 'bun:sqlite';
import { sharedCalendar } from '../analytics';
import type { createAnalyticsService } from '../analytics-cache/service';
import type {
  PublicHomeBootstrap,
  PublicPageState,
} from '../../shared/public-page';
import type { ShareCardData } from '../../shared/share-card';
import { buildCopy } from './build';
import type { RenderedShareCard } from './card';
import { servePublicPage } from './serve';
import { createPublicStore, type Copy, type Setting } from './store';

const RETRY_AFTER_FAILURE_MS = 60000;

/** An owner request the route answers with `status` and this message. */
export class PublicPageError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export class PublicPageConflictError extends PublicPageError {
  constructor(message: string) {
    super(message, 409);
  }
}

type Outcome = 'built' | 'empty' | 'failed';

export async function createPublicPage(
  db: Database,
  options: {
    directory: string;
    analytics: Pick<ReturnType<typeof createAnalyticsService>, 'handle'>;
    rendering?: {
      template: (initial: PublicHomeBootstrap, head?: string) => string;
      card?: (data: ShareCardData) => Promise<Uint8Array | RenderedShareCard>;
      cardFingerprint?: string;
      build: string;
    };
    origin: string;
    timezone: () => string;
    hosts: (url: URL) => boolean;
    busy: () => boolean;
    now?: () => number;
  },
) {
  const store = createPublicStore(options.directory);
  const now = options.now ?? Date.now;
  const { rendering } = options;
  let setting: Setting = await store.readSetting();
  let copy: Copy | null = await store.readCopy();
  let empty = false;
  let emptyMark: string | null = null;
  let pausedUntil = 0;
  let inflight: Promise<Outcome> | undefined;

  const today = () => sharedCalendar(options.timezone())(now()).day;
  const stamp = () => `${today()}:${rendering?.build}`;
  const due = () =>
    !copy || copy.build !== rendering?.build || copy.day !== today();

  async function run(): Promise<Outcome> {
    try {
      const result = await buildCopy(db, {
        analytics: options.analytics,
        template: rendering!.template,
        card: rendering!.card,
        cardFingerprint: rendering!.cardFingerprint,
        previous: copy,
        origin: options.origin,
        build: rendering!.build,
        timezone: options.timezone(),
        now: now(),
      });
      if (result.empty) {
        copy = null;
        await store.clearCopy();
        empty = true;
        emptyMark = stamp();
        return 'empty';
      }
      await store.writeCopy(result.copy);
      copy = result.copy;
      empty = false;
      emptyMark = null;
      return 'built';
    } catch (error) {
      console.warn(
        'Public page build failed:',
        error instanceof Error ? error.message : String(error),
      );
      pausedUntil = now() + RETRY_AFTER_FAILURE_MS;
      return 'failed';
    }
  }

  async function attempt(force: boolean): Promise<Outcome | undefined> {
    if (inflight) return inflight;
    if (!rendering || !setting.enabled || (!force && !due())) return;
    if (!force && emptyMark === stamp()) return;
    if (!force && now() < pausedUntil) return;
    if (options.busy()) return;
    inflight = run().finally(() => {
      inflight = undefined;
    });
    return inflight;
  }

  let changes: Promise<unknown> = Promise.resolve();
  function change(update: (current: Setting) => Setting) {
    const result = changes.then(async () => {
      const next = update(setting);
      await store.writeSetting(next);
      setting = next;
    });
    changes = result.catch(() => {});
    return result;
  }

  const newToken = () => randomBytes(16).toString('base64url');

  function state(): PublicPageState {
    return {
      available: rendering !== undefined,
      enabled: setting.enabled,
      path: setting.enabled && setting.token ? `/share/${setting.token}` : null,
      built_at: copy?.built_at ?? null,
      empty,
    };
  }

  async function refresh() {
    await attempt(false);
  }

  return {
    handle(req: Request, url: URL): Response | null {
      return servePublicPage(req, url, {
        setting,
        copy,
        build: rendering?.build ?? '',
        hosts: options.hosts,
      });
    },
    state,
    async setEnabled(enabled: boolean): Promise<PublicPageState> {
      if (!rendering) throw new Error('The public page is unavailable.');
      await change((current) => ({
        enabled,
        token: enabled ? (current.token ?? newToken()) : current.token,
      }));
      if (enabled) await attempt(true);
      return state();
    },
    async replaceLink(): Promise<PublicPageState> {
      if (!rendering) throw new Error('The public page is unavailable.');
      await change((current) => ({ ...current, token: newToken() }));
      return state();
    },
    async rebuild(): Promise<PublicPageState> {
      if (!rendering) throw new Error('The public page is unavailable.');
      if (!setting.enabled)
        throw new PublicPageConflictError(
          'Turn on the public page before refreshing it.',
        );
      if (options.busy())
        throw new PublicPageConflictError(
          'History import is running. Retry refreshing the public page after it finishes.',
        );
      // Joins a scheduled build already running; its outcome is this one's.
      const outcome = await attempt(true);
      if (outcome === 'failed')
        throw new PublicPageError(
          "Couldn't rebuild the public page. Visitors still see the last build. Try again in a minute.",
          500,
        );
      if (outcome === 'empty')
        throw new PublicPageConflictError(
          'There is no listening history to share yet, so the public page has nothing to show.',
        );
      return state();
    },
    refresh,
    start(intervalMs = 60000) {
      const tick = () =>
        void refresh().catch((error) =>
          console.warn(
            'Public page refresh failed:',
            error instanceof Error ? error.message : String(error),
          ),
        );
      tick();
      const timer = setInterval(tick, intervalMs);
      timer.unref?.();
      return () => clearInterval(timer);
    },
  };
}
