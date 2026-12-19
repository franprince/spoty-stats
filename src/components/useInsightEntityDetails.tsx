import { useState, type ReactNode } from 'react';
import type { CatalogKind } from '../shared/types';
import type { InsightEntity } from '../shared/insights';
import { EntityDetailsDialog } from './EntityDetailsDialog';

export function useInsightEntityDetails(query: string, timezone: string) {
  const [selected, setSelected] = useState<{
    entity: InsightEntity;
    kind: CatalogKind;
  } | null>(null);

  const detailQuery = new URLSearchParams(query);
  if (selected) detailQuery.set('content', selected.entity.content_type);

  const name = (
    entity: InsightEntity,
    kind: CatalogKind = 'artist',
  ): ReactNode => (
    <button
      type="button"
      className="ui-button is-text"
      onClick={() => setSelected({ entity, kind })}
    >
      {entity.name}
    </button>
  );

  const dialog = (
    <EntityDetailsDialog
      detail={
        selected
          ? {
              kind: selected.kind,
              item: {
                key: selected.entity.key,
                name: selected.entity.name,
                artist: selected.entity.artist,
                uri: selected.entity.uri,
              },
            }
          : null
      }
      query={detailQuery.toString()}
      timezone={timezone}
      onClose={() => setSelected(null)}
    />
  );

  return { name, dialog };
}
