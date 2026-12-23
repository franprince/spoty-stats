import { useRef } from 'react';
import { Search, X } from 'lucide-react';
import { rankingSearchLimit } from '../../shared/rankings';
import { number } from '../../api';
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
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <label className="ui-search">
      {label}
      <span className="ui-search-field">
        <Search size={17} aria-hidden="true" />
        <input
          ref={inputRef}
          value={value}
          maxLength={rankingSearchLimit}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
        />
        {value && (
          <button
            type="button"
            className="ui-search-clear"
            aria-label="Clear search"
            onClick={() => {
              onChange('');
              inputRef.current?.focus();
            }}
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </span>
    </label>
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
