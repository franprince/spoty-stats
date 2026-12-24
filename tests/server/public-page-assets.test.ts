import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createStaticHandler } from '../../src/server/static';

const dist = join(import.meta.dir, '../../dist');
const built = existsSync(join(dist, 'share.html'));

describe('public page build files', () => {
  test.skipIf(!built)(
    'every file the built public page requests is immutable',
    async () => {
      const html = readFileSync(join(dist, 'share.html'), 'utf8');
      const urls = [...html.matchAll(/\b(?:src|href)="(\/[^"]*)"/g)].map(
        (match) => match[1]!,
      );
      expect(urls.length).toBeGreaterThan(0);
      const handler = createStaticHandler(dist);
      for (const url of urls) {
        const res = await handler.handle(
          new Request(`http://127.0.0.1:3005${url}`),
        );
        expect([url, res.headers.get('Cache-Control')]).toEqual([
          url,
          'public, max-age=31536000, immutable',
        ]);
      }
      handler.close();
    },
  );

  test.skipIf(!built)('the built public page has one robots meta', () => {
    const html = readFileSync(join(dist, 'share.html'), 'utf8');
    expect(html.match(/<meta name="robots"[^>]*>/g)?.length).toBe(1);
    expect(html).toContain('content="noindex, nofollow"');
  });

  test.skipIf(!built)(
    'the built public page static closure excludes authenticated App markers',
    () => {
      const html = readFileSync(join(dist, 'share.html'), 'utf8');
      const assetUrls = [
        ...html.matchAll(/\b(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g),
      ].map((match) => match[1]!);
      expect(assetUrls.length).toBeGreaterThan(0);

      const closure = assetUrls
        .map((url) => readFileSync(join(dist, url.slice(1)), 'utf8'))
        .join('\n');

      const forbiddenMarkers = [
        'Archive unavailable',
        'Your archive is empty. Import history to get started.',
        'Could not sign out',
        'route-moments',
        'route-explore',
        'route-sign-in',
        'archive-filters',
        'Main navigation',
      ];
      for (const marker of forbiddenMarkers) {
        expect(closure).not.toContain(marker);
      }
    },
  );

  test.skipIf(!built)(
    'FrameEditor is a dynamic-only chunk excluded from share.html and initial Home static preloads',
    () => {
      type ManifestEntry = {
        file: string;
        src?: string;
        isEntry?: boolean;
        isDynamicEntry?: boolean;
        imports?: string[];
        dynamicImports?: string[];
        css?: string[];
      };

      const manifest = JSON.parse(
        readFileSync(join(dist, '.vite/manifest.json'), 'utf8'),
      ) as Record<string, ManifestEntry>;
      const html = readFileSync(join(dist, 'share.html'), 'utf8');

      const editorKey = 'src/components/artwork/FrameEditor.tsx';
      const editorEntry = manifest[editorKey];
      expect(editorEntry).toBeDefined();
      expect(editorEntry!.isDynamicEntry).toBe(true);
      expect(editorEntry!.isEntry).toBeUndefined();
      expect(editorEntry!.css?.length ?? 0).toBeGreaterThan(0);

      // Excluded from share.html static script/stylesheet preloads
      expect(html).not.toContain(`/${editorEntry!.file}`);
      for (const cssFile of editorEntry!.css ?? []) {
        expect(html).not.toContain(`/${cssFile}`);
      }

      // Collect static import closure starting from an entry key
      const collectStaticClosure = (startKey: string): Set<string> => {
        const visited = new Set<string>();
        const stack = [startKey];
        while (stack.length > 0) {
          const key = stack.pop()!;
          if (visited.has(key)) continue;
          visited.add(key);
          for (const imp of manifest[key]?.imports ?? []) {
            stack.push(imp);
          }
        }
        return visited;
      };

      const shareClosure = collectStaticClosure('share.html');
      expect(shareClosure.has(editorKey)).toBe(false);

      const homeKey = 'src/components/home/Home.tsx';
      const homeEntry = manifest[homeKey];
      expect(homeEntry).toBeDefined();
      const homeClosure = collectStaticClosure(homeKey);
      expect(homeClosure.has(editorKey)).toBe(false);
      const homeDynamicImports = new Set(
        [...homeClosure].flatMap((key) => manifest[key]?.dynamicImports ?? []),
      );
      expect(homeDynamicImports.has(editorKey)).toBe(true);
    },
  );
});
