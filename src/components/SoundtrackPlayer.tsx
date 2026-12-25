import { memo, useMemo, type CSSProperties } from 'react';
import { Player } from '@remotion/player';
import { SoundtrackVideo } from '../video/SoundtrackVideo';
import {
  soundtrackFps,
  soundtrackHeight,
  soundtrackWidth,
  type SoundtrackData,
} from '../shared/soundtrack';

const playerStyle: CSSProperties = { width: '100%', aspectRatio: '9 / 16' };

function SoundtrackPlayer({ data }: { data: SoundtrackData }) {
  const inputProps = useMemo(() => ({ data }), [data]);
  return (
    <Player
      component={SoundtrackVideo}
      inputProps={inputProps}
      durationInFrames={data.options.seconds * soundtrackFps}
      compositionWidth={soundtrackWidth}
      compositionHeight={soundtrackHeight}
      fps={soundtrackFps}
      controls
      style={playerStyle}
    />
  );
}

export default memo(SoundtrackPlayer);
