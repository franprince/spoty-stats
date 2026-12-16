import { renderStill } from '@remotion/renderer';
import type { ShareCardData } from '../shared/share-card';
import { runRemotionWorker } from './remotion-worker';

await runRemotionWorker<ShareCardData>({
  compositionId: 'ShareCard',
  fallbackError: 'Share card rendering failed.',
  async render({ browser, composition, serveUrl, inputProps, output }) {
    await renderStill({
      composition,
      serveUrl,
      inputProps,
      puppeteerInstance: browser,
      output,
      imageFormat: 'jpeg',
      jpegQuality: 88,
      logLevel: 'error',
    });
  },
});
