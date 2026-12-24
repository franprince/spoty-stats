import { createHash, randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import type { Database } from 'bun:sqlite';
import { sharedCalendar } from '../analytics';
import { readPreferences } from '../preferences';
import type { HomeTimeline } from '../../shared/home-timeline';
import type { PublicHomeBootstrap } from '../../shared/public-page';
import { shareCardData, type ShareCardData } from '../../shared/share-card';
import { shareCardId, type RenderedShareCard } from './card';
import { shareHead } from './meta';
import type { Card, Copy } from './store';

const gzipAsync = promisify(gzip);
const brotliAsync = promisify(brotliCompress);

export interface BuildOptions {
  analytics: {
    handle(req: Request, url: URL): Promise<Response | null>;
  };
  template: (initial: PublicHomeBootstrap, head?: string) => string;
  card?: (data: ShareCardData) => Promise<Uint8Array | RenderedShareCard>;
  cardFingerprint?: string;
  previous?: Pick<Copy, 'card' | 'oldCard'> | null;
  origin: string;
  build: string;
  timezone: string;
  now: number;
}

export type BuildResult = { empty: true } | { empty: false; copy: Copy };

export async function buildCopy(
  db: Database,
  options: BuildOptions,
): Promise<BuildResult> {
  const { timezone, now } = options;
  const endpoint = new URL('http://public.local/api/home-timeline');
  endpoint.searchParams.set('timezone', timezone);
  const answer = await options.analytics.handle(
    new Request(endpoint),
    endpoint,
  );
  if (!answer?.ok) throw new Error('The Home timeline is unavailable.');
  const full = (await answer.json()) as HomeTimeline;
  const timeline: PublicHomeBootstrap['timeline'] = {
    period: full.period,
    from: full.from,
    to: full.to,
    truncated: full.truncated,
    months: full.months,
    summary: full.summary,
    media: full.media,
  };
  if (timeline.summary.events === 0) return { empty: true };

  const onHome = new Set<string>();
  for (const leader of timeline.summary.leaders) onHome.add(leader.key);
  for (const month of timeline.months)
    for (const leader of month.leaders) onHome.add(leader.key);
  const preferences = readPreferences(db);
  const frames: PublicHomeBootstrap['frames']['frames'] = {};
  for (const [key, frame] of Object.entries(preferences.frames ?? {}))
    if (key.startsWith('artist:') && onHome.has(key.slice('artist:'.length)))
      frames[key] = frame;
  const builtAt = new Date(now);
  const initial: PublicHomeBootstrap = {
    timezone,
    built_at: builtAt.toISOString(),
    timeline,
    frames: {
      ...(preferences.defaultFrame && {
        defaultFrame: preferences.defaultFrame,
      }),
      frames,
    },
  };
  const cardData = shareCardData(timeline, frames);
  const cardId = shareCardId(cardData, options.cardFingerprint);
  // A CDN can hand out yesterday's page for an hour, so its picture stays up.
  let card: Card | null = options.previous?.card ?? null;
  let oldCard: Card | null = options.previous?.oldCard ?? null;
  if (options.card) {
    if (card?.id === cardId) {
      oldCard = null;
    } else {
      try {
        const rendered = await options.card(cardData);
        const image =
          rendered instanceof Uint8Array ? rendered : rendered.image;
        const degraded =
          !(rendered instanceof Uint8Array) && Boolean(rendered.degraded);
        oldCard = card ?? oldCard;
        let id = cardId;
        if (degraded) {
          // Keep serving the initials fallback, but under a non-reusable ID so the
          // next rebuild retries and CDNs do not pin it to the content-addressed URL.
          do {
            id = randomBytes(16).toString('hex');
          } while (id === cardId);
        }
        card = { id, image };
      } catch (error) {
        oldCard = null;
        console.warn(
          'Share card rendering failed:',
          error instanceof Error ? error.message : String(error),
        );
      }
    }
  }
  const head = shareHead(
    cardData,
    card && `${options.origin}/share/card/${card.id}.jpg`,
  );
  const html = Buffer.from(options.template(initial, head), 'utf8');
  const [gz, br] = await Promise.all([
    gzipAsync(html, { level: 9 }),
    brotliAsync(html, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
    }),
  ]);
  const digest = createHash('sha256').update(html).digest('hex');
  return {
    empty: false,
    copy: {
      day: sharedCalendar(timezone)(now).day,
      build: options.build,
      built_at: initial.built_at,
      etag: `"${digest.slice(0, 32)}"`,
      html: new Uint8Array(html),
      gzip: new Uint8Array(gz),
      br: new Uint8Array(br),
      card,
      oldCard,
    },
  };
}
