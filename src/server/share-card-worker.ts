import {
  openBrowser,
  renderStill,
  selectComposition,
} from '@remotion/renderer';
import type { ShareCardData } from '../shared/share-card';

const [input, output, serveUrl] = process.argv.slice(2);
let browser: Awaited<ReturnType<typeof openBrowser>> | undefined;
let code = 0;
try {
  const data: ShareCardData = await Bun.file(input).json();
  browser = await openBrowser('chrome', {
    browserExecutable: process.env.VIDEO_BROWSER_EXECUTABLE,
    logLevel: 'error',
  });
  const inputProps = { data };
  const composition = await selectComposition({
    serveUrl,
    id: 'ShareCard',
    inputProps,
    puppeteerInstance: browser,
    logLevel: 'error',
  });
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
} catch (error) {
  console.error(
    error instanceof Error ? error.message : 'Share card rendering failed.',
  );
  code = 1;
} finally {
  await browser?.close({ silent: true });
}
process.exit(code);
