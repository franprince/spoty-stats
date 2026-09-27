import type { InsightEntity } from '../../shared/insights';

export const fixed = (value: number) => value.toFixed(1);
export const hourLabel = (hour: number) =>
  `${String(hour).padStart(2, '0')}:00`;
export const entityKey = (entity: InsightEntity) =>
  `${entity.content_type}:${entity.key}`;
