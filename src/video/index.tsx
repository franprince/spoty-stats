// Artist names fall back to these faces in headless renders, Japanese included.
import '@fontsource/noto-sans/400.css';
import '@fontsource/noto-sans/700.css';
import '@fontsource/noto-sans-jp/400.css';
import '@fontsource/noto-sans-jp/700.css';
import { Composition, Still, registerRoot } from 'remotion';
import { ShareCard } from './ShareCard';
import { SoundtrackVideo } from './SoundtrackVideo';
import {
  soundtrackFps,
  soundtrackHeight,
  soundtrackWidth,
  type SoundtrackData,
} from '../shared/soundtrack';
import {
  shareCardHeight,
  shareCardWidth,
  type ShareCardData,
} from '../shared/share-card';

export function Root() {
  return (
    <>
      <Still
        id="ShareCard"
        component={ShareCard}
        width={shareCardWidth}
        height={shareCardHeight}
        defaultProps={{
          data: {
            hours: null,
            events: 0,
            months: 0,
            since: null,
            leaders: [],
          } as ShareCardData,
        }}
      />
      <Composition
        id="Soundtrack"
        component={SoundtrackVideo}
        width={soundtrackWidth}
        height={soundtrackHeight}
        fps={soundtrackFps}
        durationInFrames={45 * soundtrackFps}
        defaultProps={{ data: { options: { seconds: 45 } } as SoundtrackData }}
        calculateMetadata={({ props }) => ({
          durationInFrames: props.data.options.seconds * soundtrackFps,
        })}
      />
    </>
  );
}
registerRoot(Root);
