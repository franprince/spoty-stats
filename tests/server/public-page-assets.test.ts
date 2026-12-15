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
});
