import type { CatalogItem } from './types';

export interface ArtistGroup {
  key: string;
  name: string;
  members: string[];
  updated_at: string;
}
export interface ArtistProfile {
  artist_key: string;
  artist_id: string;
  selected_at: string;
}
export interface ArtistEntry {
  key: string;
  name: string;
  count: number;
  group_key: string | null;
}
export interface ArtistConfiguration {
  key: string;
  revision: number;
  name: string;
  group: ArtistGroup | null;
  members: ArtistEntry[];
  profile: ArtistProfile | null;
  candidates: CatalogItem[];
}
