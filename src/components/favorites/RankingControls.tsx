import { useId, type RefObject } from 'react';
import { rankingSearchLimit, type RankingSort } from '../../shared/rankings';
import { Pagination, SearchField } from '../ui';
import { pageSize } from './ranking-query';

const sortOptions: readonly { value: RankingSort; label: string }[] = [
  { value: 'events', label: 'Listens' },
  { value: 'measured_time', label: 'Measured time' },
];

export function RankingSortControl({
  value,
  onChange,
}: {
  value: RankingSort;
  onChange: (next: RankingSort) => void;
}) {
  const labelId = useId();
  return (
    <div className="ranking-sort">
      <span id={labelId} className="ranking-sort-label">
        Rank by
      </span>
      <div
        className="ui-chips is-segmented ranking-sort-chips"
        role="group"
        aria-labelledby={labelId}
      >
        {sortOptions.map((option) => (
          <button
            key={option.value}
            type="button"
            className="ui-chip"
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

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
