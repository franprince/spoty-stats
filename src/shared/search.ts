import type { Ranking } from './types';

export const globalSearchLimit = 6;
export const globalSearchMaxLimit = 20;

export type SearchScope = 'all' | 'period';

export interface GlobalSearchResponse {
  query: string;
  scope: SearchScope;
  artists: Ranking[];
  tracks: Ranking[];
  albums: Ranking[];
  totals: {
    artists: number;
    tracks: number;
    albums: number;
  };
}
