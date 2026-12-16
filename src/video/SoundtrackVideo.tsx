import { useCurrentFrame } from 'remotion';
import type { SoundtrackData } from '../shared/soundtrack';
import { ArtistRace } from './ArtistRace';

export function SoundtrackVideo({ data }: { data: SoundtrackData }) {
  return (
    <ArtistRace
      data={data}
      frame={useCurrentFrame()}
      theme={data.options.theme}
    />
  );
}
