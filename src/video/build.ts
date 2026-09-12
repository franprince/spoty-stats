import { bundle } from '@remotion/bundler';
import { resolve } from 'node:path';

await bundle({
  entryPoint: resolve('src/video/index.tsx'),
  outDir: resolve('dist-video'),
  publicDir: null,
  enableCaching: false,
});
console.log('Soundtrack video bundle built.');
// Remotion documents that Bun render/bundle processes can retain handles.
process.exit(0);
