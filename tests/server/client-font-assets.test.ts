import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dist = join(import.meta.dir, '../../dist');
const distAssets = join(dist, 'assets');
const manifestPath = join(dist, '.vite/manifest.json');
const distVideo = join(import.meta.dir, '../../dist-video');
const videoBundlePath = join(distVideo, 'bundle.js');

const builtClient = existsSync(distAssets) && existsSync(manifestPath);
const builtVideo = existsSync(videoBundlePath);

describe('client font build assets', () => {
  test.skipIf(!builtClient)(
    'dist/assets/ contains no noto-sans font files',
    () => {
      const assets = readdirSync(distAssets);
      const notoAssets = assets.filter((name) =>
        name.toLowerCase().includes('noto-sans'),
      );
      expect(notoAssets).toEqual([]);
    },
  );

  test.skipIf(!builtClient)(
    'dist/.vite/manifest.json contains no noto-sans entries',
    () => {
      const manifestRaw = readFileSync(manifestPath, 'utf8');
      const manifest = JSON.parse(manifestRaw) as Record<
        string,
        { file?: string; assets?: string[]; css?: string[] }
      >;
      const notoEntries = Object.entries(manifest).filter(
        ([key, entry]) =>
          key.toLowerCase().includes('noto-sans') ||
          entry.file?.toLowerCase().includes('noto-sans') ||
          entry.assets?.some((asset) =>
            asset.toLowerCase().includes('noto-sans'),
          ) ||
          entry.css?.some((css) => css.toLowerCase().includes('noto-sans')),
      );
      expect(notoEntries).toEqual([]);
    },
  );

  test.skipIf(!builtClient)(
    'SoundtrackPlayer CSS contains no Noto Sans @font-face rules',
    () => {
      const cssFiles = readdirSync(distAssets).filter(
        (name) => name.startsWith('SoundtrackPlayer') && name.endsWith('.css'),
      );
      for (const file of cssFiles) {
        const css = readFileSync(join(distAssets, file), 'utf8');
        expect(css).not.toMatch(/font-family:\s*['"]?Noto Sans/i);
      }
    },
  );

  test.skipIf(!builtVideo)(
    'dist-video/ retains bundled Noto Sans and Noto Sans JP weights',
    () => {
      const bundle = readFileSync(videoBundlePath, 'utf8');
      expect(bundle).toMatch(
        /font-family:\s*'Noto Sans';[\s\S]*?font-weight:\s*400/,
      );
      expect(bundle).toMatch(
        /font-family:\s*'Noto Sans';[\s\S]*?font-weight:\s*700/,
      );
      expect(bundle).toMatch(
        /font-family:\s*'Noto Sans JP';[\s\S]*?font-weight:\s*400/,
      );
      expect(bundle).toMatch(
        /font-family:\s*'Noto Sans JP';[\s\S]*?font-weight:\s*700/,
      );
      const woff2Files = readdirSync(distVideo).filter((name) =>
        name.endsWith('.woff2'),
      );
      expect(woff2Files.length).toBeGreaterThan(0);
    },
  );
});
