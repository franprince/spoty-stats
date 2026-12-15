import { useCurrentFrame } from 'remotion';
import type { SoundtrackData } from '../shared/soundtrack';
import { ArtistRace } from './ArtistRace';
// Artist names fall back to these faces, Japanese included.
import '@fontsource/noto-sans/400.css';
import '@fontsource/noto-sans/700.css';
import '@fontsource/noto-sans-jp/400.css';
import '@fontsource/noto-sans-jp/700.css';

export function SoundtrackVideo({ data }: { data: SoundtrackData }) {
  return (
    <ArtistRace
      data={data}
      frame={useCurrentFrame()}
      theme={data.options.theme}
    />
  );
}
