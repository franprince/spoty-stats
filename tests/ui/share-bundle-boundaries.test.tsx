import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '../..');
const readSource = (relativePath: string) =>
  readFileSync(join(root, relativePath), 'utf8');

describe('public share bundle boundaries', () => {
  it('keeps public-bootstrap.tsx decoupled from bootstrap.tsx', () => {
    const source = readSource('src/public-bootstrap.tsx');
    expect(source).not.toMatch(/from\s+['"]\.\/bootstrap['"]/);
    expect(source).toMatch(/from\s+['"]\.\/parse-bootstrap['"]/);
  });

  it('keeps parse-bootstrap.ts free of application imports', () => {
    const source = readSource('src/parse-bootstrap.ts');
    const allImports = source.match(/^\s*import\s/gm) ?? [];
    const fromImports = [
      ...source.matchAll(/^\s*import\s+[^;]+from\s+['"]([^'"]+)['"]/gm),
    ].map((match) => match[1]);
    expect(allImports).toHaveLength(fromImports.length);
    expect(fromImports).toEqual(['./shared/guards']);
    expect(readSource('src/shared/guards.ts')).not.toMatch(/^\s*import\s/m);
  });

  it('prevents NowPlayingDeck.tsx and DetailsDeck.tsx from statically importing FrameEditor', () => {
    for (const file of [
      'src/components/home/NowPlayingDeck.tsx',
      'src/components/details/DetailsDeck.tsx',
    ]) {
      const source = readSource(file);
      expect(source).not.toMatch(
        /^\s*import\s+[^;]*from\s+['"][^'"]*FrameEditor['"]/m,
      );
      expect(source).toMatch(/from\s+['"][^'"]*FrameToggle['"]/);
      expect(source).toMatch(/from\s+['"][^'"]*FrameEditorPanel['"]/);
    }

    const panelSource = readSource(
      'src/components/artwork/FrameEditorPanel.tsx',
    );
    expect(panelSource).not.toMatch(
      /^\s*import\s+[^;]*from\s+['"][^'"]*FrameEditor['"]/m,
    );
    expect(panelSource).toMatch(/lazyWithRetry\s*\(/);
    expect(panelSource).toMatch(/import\(\s*['"]\.\/FrameEditor['"]\s*\)/);
  });

  it('keeps editor-only CSS rules out of art.css and imported only by FrameEditor.tsx', () => {
    const artCss = readSource('src/components/artwork/art.css');
    const editorCss = readSource('src/components/artwork/frame-editor.css');
    const editorTsx = readSource('src/components/artwork/FrameEditor.tsx');
    const toggleTsx = readSource('src/components/artwork/FrameToggle.tsx');

    expect(artCss).toContain('.artist-art');
    expect(artCss).toContain('.artist-window');
    expect(artCss).toContain('.artist-toggle');
    expect(artCss).not.toContain('.artist-editor');

    expect(editorCss).toContain('.artist-editor');
    expect(editorCss).not.toContain('.artist-toggle');

    expect(editorTsx).toMatch(/import\s+['"]\.\/frame-editor\.css['"]/);
    expect(toggleTsx).not.toContain('frame-editor.css');
  });
});
