import {
  makeCancelSignal,
  openBrowser,
  selectComposition,
} from '@remotion/renderer';

type BrowserInstance = Awaited<ReturnType<typeof openBrowser>>;
type Composition = Awaited<ReturnType<typeof selectComposition>>;
type CancelSignal = ReturnType<typeof makeCancelSignal>['cancelSignal'];

export interface RemotionWorkerContext<TData> {
  browser: BrowserInstance;
  composition: Composition;
  serveUrl: string;
  inputProps: { data: TData };
  output: string;
  cancelSignal?: CancelSignal;
}

export interface RemotionWorkerOptions<TData> {
  compositionId: string;
  fallbackError: string;
  cancellable?: boolean;
  render: (context: RemotionWorkerContext<TData>) => Promise<void>;
}

export interface RemotionWorkerDeps {
  argv?: string[];
  readInput?: (path: string) => Promise<unknown>;
  openBrowser?: typeof openBrowser;
  selectComposition?: typeof selectComposition;
  makeCancelSignal?: typeof makeCancelSignal;
  onSignal?: (signal: 'SIGTERM' | 'SIGINT', listener: () => void) => void;
  logError?: (message: string) => void;
  exit?: (code: number) => void;
  browserExecutable?: string;
}

export async function runRemotionWorker<TData>(
  options: RemotionWorkerOptions<TData>,
  deps: RemotionWorkerDeps = {},
): Promise<void> {
  const [input, output, serveUrl] = deps.argv ?? process.argv.slice(2);
  const readInput = deps.readInput ?? ((path: string) => Bun.file(path).json());
  const open = deps.openBrowser ?? openBrowser;
  const select = deps.selectComposition ?? selectComposition;
  const createCancel = deps.makeCancelSignal ?? makeCancelSignal;
  const onSignal =
    deps.onSignal ??
    ((signal: 'SIGTERM' | 'SIGINT', listener: () => void) => {
      process.on(signal, listener);
    });
  const logError =
    deps.logError ?? ((message: string) => console.error(message));
  const exit = deps.exit ?? ((code: number) => process.exit(code));
  const browserExecutable =
    'browserExecutable' in deps
      ? deps.browserExecutable
      : process.env.VIDEO_BROWSER_EXECUTABLE;

  let cancelSignal: CancelSignal | undefined;
  if (options.cancellable) {
    const cancellation = createCancel();
    cancelSignal = cancellation.cancelSignal;
    onSignal('SIGTERM', cancellation.cancel);
    onSignal('SIGINT', cancellation.cancel);
  }

  let browser: BrowserInstance | undefined;
  let code = 0;
  try {
    const data = (await readInput(input)) as TData;
    browser = await open('chrome', {
      browserExecutable,
      logLevel: 'error',
    });
    const inputProps = { data };
    const composition = await select({
      serveUrl,
      id: options.compositionId,
      inputProps,
      puppeteerInstance: browser,
      logLevel: 'error',
    });
    await options.render({
      browser,
      composition,
      serveUrl,
      inputProps,
      output,
      cancelSignal,
    });
  } catch (error) {
    logError(error instanceof Error ? error.message : options.fallbackError);
    code = 1;
  } finally {
    await browser?.close({ silent: true });
  }
  exit(code);
}
