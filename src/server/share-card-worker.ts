import { renderStill } from '@remotion/renderer';
import {
  shareCardImageFallbackMarker,
  type ShareCardData,
} from '../shared/share-card';
import { runRemotionWorker } from './remotion-worker';

await runRemotionWorker<ShareCardData>({
  compositionId: 'ShareCard',
  fallbackError: 'Share card rendering failed.',
  async render({ browser, composition, serveUrl, inputProps, output }) {
    let degraded = false;
    await renderStill({
      composition,
      serveUrl,
      inputProps,
      puppeteerInstance: browser,
      output,
      imageFormat: 'jpeg',
      jpegQuality: 88,
      logLevel: 'error',
      onBrowserLog(log) {
        if (log.text.includes(shareCardImageFallbackMarker)) degraded = true;
      },
    });
    process.stdout.write(`${JSON.stringify({ degraded })}\n`);
  },
});
