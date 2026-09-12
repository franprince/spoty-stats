import { Player } from '@remotion/player';
import { SoundtrackVideo } from '../video/SoundtrackVideo';
import {
  soundtrackFps,
  soundtrackHeight,
  soundtrackWidth,
  type SoundtrackData,
} from '../shared/soundtrack';

export default function SoundtrackPlayer({ data }: { data: SoundtrackData }) {
  return (
    <Player
      component={SoundtrackVideo}
      inputProps={{ data }}
      durationInFrames={data.options.seconds * soundtrackFps}
      compositionWidth={soundtrackWidth}
      compositionHeight={soundtrackHeight}
      fps={soundtrackFps}
      controls
      style={{ width: '100%', aspectRatio: '9 / 16' }}
    />
  );
}
