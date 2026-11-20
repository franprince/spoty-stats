import type { CatalogKind, Ranking } from '../../shared/types';

/** An artist, album or song as Home lists it. */
export type Entity = {
  key: string;
  name: string;
  artist?: string;
  events: number;
  measured_ms: number;
};

/** What an opened details dialog shows. */
export type Detail = { kind: CatalogKind; item: Ranking };

/** The details of a row of Home's lists, as the details dialog takes them. */
export function detailOf(kind: CatalogKind, row: Entity): Detail {
  return {
    kind,
    item: {
      key: row.key,
      name: row.name,
      artist: row.artist ?? '',
      uri: null,
      count: row.events,
      measured_ms: row.measured_ms,
      measured_events: 0,
      first_observed: '',
    },
  };
}
