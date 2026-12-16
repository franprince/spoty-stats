import { renderMedia } from '@remotion/renderer';
import type { SoundtrackData } from '../shared/soundtrack';
import { runRemotionWorker } from './remotion-worker';

await runRemotionWorker<SoundtrackData>({
  compositionId: 'Soundtrack',
  fallbackError: 'Video rendering failed.',
  cancellable: true,
  async render({
    browser,
    composition,
    serveUrl,
    inputProps,
    output,
    cancelSignal,
  }) {
    let last = -1;
    await renderMedia({
      composition,
      serveUrl,
      inputProps,
      puppeteerInstance: browser,
      outputLocation: output,
      codec: 'h264',
      pixelFormat: 'yuv420p',
      muted: true,
      concurrency: 1,
      x264Preset: 'veryfast',
      crf: 20,
      cancelSignal,
      logLevel: 'error',
      onProgress: ({ progress }) => {
        const percent = Math.floor(progress * 100);
        if (percent !== last) {
          last = percent;
          console.log(JSON.stringify({ progress: percent / 100 }));
        }
      },
    });
  },
});
