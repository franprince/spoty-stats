import { rankingSearchLimit } from '../../shared/rankings';
import { number } from '../../api';
import { SearchField } from '../ui';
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
}: {
  offset: number;
  total: number | null;
  onPageChange: (next: number) => void;
}) {
  if (total !== null && total <= pageSize) return null;
  return (
    <nav className="ui-table-pagination" aria-label="Ranking pages">
      <button
        disabled={offset === 0}
        onClick={() => onPageChange(Math.max(0, offset - pageSize))}
      >
        Previous
      </button>
      <span>
        {`${number(offset + 1)}–${number(
          total === null
            ? offset + pageSize
            : Math.min(offset + pageSize, total),
        )}` + (total === null ? '' : ` of ${number(total)}`)}
      </span>
      <button
        disabled={total !== null && offset + pageSize >= total}
        onClick={() => onPageChange(offset + pageSize)}
      >
        Next
      </button>
    </nav>
  );
}
