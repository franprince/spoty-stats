import { useQuery } from '@tanstack/react-query';
import type { OnRepeatResponse } from '../../shared/types';
import { api } from '../../api';
import { QueryFeedback } from '../QueryFeedback';
import {
  EmptySelectionState,
  filtersFromQuery,
  type FilteredViewProps,
} from '../ui';
import { OnRepeat } from '../OnRepeat';

export function OnRepeatSection({
  query,
  filters,
  archive,
  recovery,
}: FilteredViewProps) {
  const repeat = useQuery({
    queryKey: ['on-repeat', query],
    queryFn: ({ signal }) =>
      api<OnRepeatResponse>('/api/on-repeat?' + query, { signal }),
  });
  const data = repeat.data;
  return (
    <>
      <QueryFeedback
        query={repeat}
        label="Finding what's on repeat…"
        layout="dashboard"
      />
      {data &&
        (data.empty ? (
          <EmptySelectionState
            filters={filters ?? filtersFromQuery(query)}
            archive={archive}
            resolvedPeriod={data.period}
            recovery={recovery}
          />
        ) : (
          <OnRepeat report={data} />
        ))}
    </>
  );
}
