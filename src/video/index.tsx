import { Composition, registerRoot } from 'remotion';
import { SoundtrackVideo } from './SoundtrackVideo';
import {
  soundtrackFps,
  soundtrackHeight,
  soundtrackWidth,
  type SoundtrackData,
} from '../shared/soundtrack';

export function Root() {
  return (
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
  );
}
registerRoot(Root);
