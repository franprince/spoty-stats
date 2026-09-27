import type { ReactNode } from 'react';
import type { CatalogKind } from '../../shared/types';
import type { InsightEntity } from '../../shared/insights';

export type EntityName = (
  entity: InsightEntity,
  kind?: CatalogKind,
) => ReactNode;
