import {
  openBrowser,
  selectComposition,
  renderMedia,
  makeCancelSignal,
} from '@remotion/renderer';
import type { SoundtrackData } from '../shared/soundtrack';

const [input, output, serveUrl] = process.argv.slice(2);
const { cancel, cancelSignal } = makeCancelSignal();
process.on('SIGTERM', cancel);
process.on('SIGINT', cancel);
let browser: Awaited<ReturnType<typeof openBrowser>> | undefined;
let code = 0;
try {
  const data: SoundtrackData = await Bun.file(input).json();
  browser = await openBrowser('chrome', {
    browserExecutable: process.env.VIDEO_BROWSER_EXECUTABLE,
    logLevel: 'error',
  });
  const inputProps = { data };
  const composition = await selectComposition({
    serveUrl,
    id: 'Soundtrack',
    inputProps,
    puppeteerInstance: browser,
    logLevel: 'error',
  });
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
} catch (error) {
  console.error(
    error instanceof Error ? error.message : 'Video rendering failed.',
  );
  code = 1;
} finally {
  await browser?.close({ silent: true });
}
process.exit(code);
