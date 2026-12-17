import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import type { Database } from 'bun:sqlite';
import type { HomeBootstrap } from '../home-bootstrap';
import type { PublicHomeBootstrap } from '../shared/public-page';
import type { createApp } from './http';
import type { createAnalyticsService } from './analytics-cache/service';
import { readStamp, sameStamp } from './analytics-cache/request';
import { acceptsGzip } from './compression';
import { homeMonthParam } from '../shared/home-timeline';

const compress = promisify(gzip);
const FILTER_PARAMS = [
  'range',
  'anchor',
  'from',
  'to',
  'content',
  'minimum_ms',
];
type Manifest = Record<
  string,
  { file: string; imports?: string[]; css?: string[] }
>;
type Render = (initial: HomeBootstrap) => string;

export function pageTemplate<T>(
  html: string,
  manifest: Manifest,
  entry: string,
  scriptId: string,
  render: (initial: T) => string,
) {
  // Include the lazy chunk's static dependencies before the first paint.
  const links = new Set<string>();
  // Vite already links an HTML entry's own script, preloads and styles.
  const visited = new Set(['index.html', 'share.html']);
  function include(key: string) {
    if (visited.has(key)) return;
    visited.add(key);
    const chunk = manifest[key];
    links.add(`<link rel="modulepreload" crossorigin href="/${chunk.file}">`);
    for (const dependency of chunk.imports ?? []) include(dependency);
    for (const css of chunk.css ?? [])
      links.add(`<link rel="stylesheet" crossorigin href="/${css}">`);
  }
  include(entry);
  const template = html.replace('</head>', [...links].join('\n') + '</head>');
  return (initial: T, head = '') => {
    const markup = render(initial);
    if (markup.includes('<!--$!-->'))
      throw new Error('Page suspended during SSR.');
    // Archive strings may include closing script tags or replacement tokens.
    const data = JSON.stringify(initial).replaceAll('<', '\\u003c');
    return template
      .replace('</head>', () => head + '</head>')
      .replace(
        '<div id="root"></div>',
        () =>
          `<div id="root">${markup}</div><script id="${scriptId}" type="application/json">${data}</script>`,
      );
  };
}

export function homeTemplate(html: string, manifest: Manifest, render: Render) {
  return pageTemplate<HomeBootstrap>(
    html,
    manifest,
    'src/components/home/Home.tsx',
    'home-bootstrap',
    render,
  );
}

export async function loadHomeTemplate() {
  const entry = resolve('dist-ssr/entry-server.js');
  const manifest = Bun.file('dist/.vite/manifest.json');
  if (!(await Bun.file(entry).exists()) || !(await manifest.exists())) return;
  const { renderHome } = await import(entry);
  return homeTemplate(
    await Bun.file('dist/index.html').text(),
    await manifest.json(),
    renderHome,
  );
}

export const publicBuild = (manifest: string, shell: string) =>
  createHash('sha256')
    .update(manifest)
    .update('\0')
    .update(shell)
    .digest('hex')
    .slice(0, 16);

export async function loadPublicTemplate() {
  const entry = resolve('dist-ssr/entry-server.js');
  const manifestFile = Bun.file('dist/.vite/manifest.json');
  const shell = Bun.file('dist/share.html');
  if (
    !(await Bun.file(entry).exists()) ||
    !(await manifestFile.exists()) ||
    !(await shell.exists())
  )
    return;
  const { renderPublicHome } = await import(entry);
  if (typeof renderPublicHome !== 'function') return;
  const manifestText = await manifestFile.text();
  const html = await shell.text();
  return {
    template: pageTemplate<PublicHomeBootstrap>(
      html,
      JSON.parse(manifestText),
      'share.html',
      'public-home',
      renderPublicHome,
    ),
    build: publicBuild(manifestText, html),
  };
}

export function createHomePage(
  db: Database,
  app: Pick<ReturnType<typeof createApp>, 'pageSession'>,
  analytics: ReturnType<typeof createAnalyticsService>,
  template: ReturnType<typeof homeTemplate>,
  fallbackTimezone: string,
) {
  return async (req: Request, url: URL) => {
    if (
      req.method !== 'GET' ||
      !['/', '/index.html'].includes(url.pathname) ||
      !['', 'home', 'overview'].includes(url.searchParams.get('tab') ?? '') ||
      // The server draws Home with the default filters only; a link that
      // carries its own opens in the browser rather than hydrating a mismatch.
      FILTER_PARAMS.some((key) => url.searchParams.has(key))
    )
      return null;
    const session = app.pageSession(req);
    if (!session?.authenticated) return null;
    const timezone = session.preferences?.timezone ?? fallbackTimezone;
    const stamp = readStamp(db);
    const endpoint = new URL('/api/home-timeline', url);
    endpoint.searchParams.set('timezone', timezone);
    // On a cold miss, let the browser open the shell and join the same worker.
    const signal = AbortSignal.any([req.signal, AbortSignal.timeout(150)]);
    const answer = await analytics
      .handle(new Request(endpoint, { signal }), endpoint)
      .catch((error) => {
        if (!signal.aborted) throw error;
        return null;
      });
    if (!answer?.ok) return null;
    const timeline = await answer.json();
    const revision = analytics.revision(timezone);
    const month = homeMonthParam(url.searchParams.get('month'));
    const html = template({
      session,
      timezone,
      timeline,
      revision,
      ...(month && { month }),
    });
    const gzip = acceptsGzip(req.headers.get('Accept-Encoding'));
    const body = gzip ? await compress(html, { level: 4 }) : html;
    // A logout or archive change can race the worker or compression.
    if (
      !app.pageSession(req)?.authenticated ||
      !sameStamp(stamp, readStamp(db), true)
    )
      return null;
    return new Response(body, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'private, no-store',
        Vary: 'Cookie, Accept-Encoding',
        'X-Content-Type-Options': 'nosniff',
        ...(gzip && { 'Content-Encoding': 'gzip' }),
      },
    });
  };
}
