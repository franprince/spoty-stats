export type ExclusionKind = 'track' | 'artist';

export interface ListeningExclusion {
  id: string;
  kind: ExclusionKind;
  name: string;
  artist: string;
  members: string[];
  created_at: string;
}
