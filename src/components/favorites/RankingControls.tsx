import type { RefObject } from 'react';
import { rankingSearchLimit } from '../../shared/rankings';
import { Pagination, SearchField } from '../ui';
import { pageSize } from './ranking-query';

export function RankingSearchField({
  label,
  placeholder,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <SearchField
      label={label}
      placeholder={placeholder}
      value={value}
      maxLength={rankingSearchLimit}
      onChange={onChange}
    />
  );
}

export function RankingPagination({
  offset,
  total,
  onPageChange,
  scrollTargetRef,
}: {
  offset: number;
  total: number | null;
  onPageChange: (next: number) => void;
  scrollTargetRef?: RefObject<HTMLElement | null>;
}) {
  return (
    <Pagination
      ariaLabel="Ranking pages"
      offset={offset}
      pageSize={pageSize}
      total={total}
      onPageChange={onPageChange}
      scrollTargetRef={scrollTargetRef}
    />
  );
}
