import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Compass } from 'lucide-react';
import { api, number } from '../../../api';
import { navigation } from '../../../navigation';
import type { CatalogKind, Filters } from '../../../shared/types';
import type {
  ContextStarts,
  StartEntity,
  StartKind,
  StartLists,
} from '../../../shared/explore-context';
import type { RecordedSpan } from '../../filters/period-years';
import {
  EntityDetailsDialog,
  type EntityDetailTarget,
} from '../../EntityDetailsDialog';
import { QueryFeedback } from '../../QueryFeedback';
import { EmptySelectionState, filtersFromQuery } from '../../ui';
import { sentence } from '../format';
import { EvidenceTable } from './EvidenceTable';
import { share } from './format';

const contextCapabilities = navigation
  .find((item) => item.id === 'explore')!
  .sections.find((item) => item.id === 'context')!.view.filters;

const kinds: { id: StartKind; label: string; meaning: string }[] = [
  {
    id: 'chosen',
    label: 'Chosen',
    meaning: 'You picked the song or pressed play (clickrow, playbtn).',
  },
  {
    id: 'continued',
    label: 'Continued',
    meaning: 'It followed the previous track (trackdone).',
  },
  {
    id: 'skipped',
    label: 'Skipped to',
    meaning: 'You pressed next or previous (fwdbtn, backbtn).',
  },
  {
    id: 'other',
    label: 'Other',
    meaning: 'Every other recorded reason, including unknown.',
  },
];
const kindLabel = Object.fromEntries(
  kinds.map((kind) => [kind.id, kind.label]),
) as Record<StartKind, string>;

function StartList({
  title,
  rule,
  empty,
  items,
  kind,
  measure,
  open,
}: {
  title: string;
  rule: string;
  empty: string;
  items: StartEntity[];
  kind: CatalogKind;
  measure: 'chosen' | 'continued';
  open: (kind: CatalogKind, item: StartEntity) => void;
}) {
  return (
    <article>
      <span className="explore-card-label">
        {measure === 'chosen' ? 'STARTED BY YOU' : 'ARRIVED BY ITSELF'}
      </span>
      <h4>{title}</h4>
      <p>{rule}</p>
      {items.length ? (
        <ol>
          {items.map((item) => (
            <li key={item.key}>
              <div>
                <button
                  type="button"
                  className="name-button"
                  onClick={() => open(kind, item)}
                >
                  {item.name || 'Unknown'}
                </button>
                {kind === 'track' && (
                  <small>{item.artist || 'Unknown artist'}</small>
                )}
              </div>
              <small>
                {number(item[measure])} of {sentence(item.starts, 'start')}{' '}
                {measure} · {share(item[measure], item.starts)}
              </small>
            </li>
          ))}
        </ol>
      ) : (
        <p className="context-empty">{empty}</p>
      )}
    </article>
  );
}

function StartGroup({
  noun,
  kind,
  minimum,
  lists,
  open,
}: {
  noun: 'song' | 'artist';
  kind: CatalogKind;
  minimum: number;
  lists: StartLists;
  open: (kind: CatalogKind, item: StartEntity) => void;
}) {
  const title = noun === 'song' ? 'Songs' : 'Artists';
  const sample = `${title} need at least ${minimum} events with a start reason.`;
  return (
    <div className="context-start-group">
      <p className="context-note">
        {number(lists.qualifying)} of {number(lists.tracked)}{' '}
        {lists.tracked === 1 ? noun : noun + 's'} with a recorded start reason{' '}
        {lists.qualifying === 1 ? 'reaches' : 'reach'} the minimum of {minimum}{' '}
        events.
      </p>
      <div className="context-start-lists">
        <StartList
          title={title + ' you choose'}
          rule={`Ranked by starts you chose, with the share of that ${noun}’s recorded starts. ${sample}`}
          empty={`No ${noun} with a chosen start reaches the minimum of ${minimum} events with a start reason.`}
          items={lists.chosen}
          kind={kind}
          measure="chosen"
          open={open}
        />
        <StartList
          title={title + ' that find you'}
          rule={`More than half of their recorded starts followed the previous track. Ranked by that share, then by the number of starts. ${sample}`}
          empty={`No ${noun} with at least ${minimum} events with a start reason mostly followed the previous track.`}
          items={lists.continued}
          kind={kind}
          measure="continued"
          open={open}
        />
      </div>
    </div>
  );
}

export function PlayStarts({
  query,
  filters,
  archive,
  onOpenImport,
  onAllHistory,
  onAnchorLatest,
  onClearMinimumMs,
  onShowAllMusic,
  onResetFilters,
}: {
  query: string;
  filters?: Filters;
  archive?: RecordedSpan;
  onOpenImport?: () => void;
  onAllHistory?: () => void;
  onAnchorLatest?: () => void;
  onClearMinimumMs?: () => void;
  onShowAllMusic?: () => void;
  onResetFilters?: () => void;
}) {
  const starts = useQuery({
    queryKey: ['explore-context', query, 'starts'],
    queryFn: () => {
      const params = new URLSearchParams(query);
      params.set('view', 'starts');
      return api<ContextStarts>('/api/explore/context?' + params);
    },
  });
  const [detail, setDetail] = useState<EntityDetailTarget | null>(null);
  const open = (kind: CatalogKind, item: StartEntity) =>
    setDetail({
      kind,
      item: {
        key: item.key,
        name: item.name,
        artist: item.artist,
        uri: item.uri,
      },
    });
  const { data } = starts;
  return (
    <div className="context-view">
      <QueryFeedback
        query={starts}
        label="Reading how your plays started…"
        layout="cards"
      />
      {data && (
        <>
          <header className="context-view-heading">
            <span className="explore-card-label">START REASONS</span>
            <h3>Songs you choose vs. songs that just play</h3>
            <p>
              How each counted music event started, according to the start
              reason in your extended exports. It records what happened in the
              app, not what you prefer.
            </p>
          </header>
          <div className="explore-reference context-denominator">
            <span>
              <strong>
                {number(data.supplied)} of{' '}
                {sentence(data.eligible, 'extended-export music event')}
              </strong>{' '}
              in this selection supplied a start reason.{' '}
              {data.selection > data.eligible &&
                `${sentence(data.selection - data.eligible, 'more counted music event')} ${data.selection - data.eligible === 1 ? 'comes' : 'come'} from sources that do not record it.`}
            </span>
          </div>
          {data.eligible === 0 ? (
            <EmptySelectionState
              variant="inset"
              icon={<Compass size={30} aria-hidden="true" />}
              headingLevel={3}
              title="No extended-export music events in this selection"
              filters={filters ?? filtersFromQuery(query)}
              capabilities={contextCapabilities}
              archive={archive}
              note="Only extended streaming-history exports record how a play started, so there is nothing to show here yet."
              onAllHistory={onAllHistory}
              onAnchorLatest={onAnchorLatest}
              onClearMinimumMs={onClearMinimumMs}
              onShowAllMusic={onShowAllMusic}
              onResetFilters={onResetFilters}
              onOpenData={onOpenImport}
            />
          ) : data.supplied === 0 ? (
            <p className="context-empty">
              None of the extended-export music events in this selection
              supplied a start reason, so how they started stays unknown.
            </p>
          ) : (
            <>
              <ul
                className="context-split"
                aria-label="How plays started in this selection"
              >
                {kinds.map((kind) => (
                  <li key={kind.id}>
                    <div>
                      <strong>{kind.label}</strong>
                      <span>
                        {number(data.split[kind.id])} ·{' '}
                        {share(data.split[kind.id], data.supplied)}
                      </span>
                    </div>
                    <span
                      className="explore-context-track"
                      role="img"
                      aria-label={`${kind.label}: ${number(data.split[kind.id])} of ${number(data.supplied)} events with a start reason`}
                    >
                      <span
                        style={{
                          width: `${(data.split[kind.id] / data.supplied) * 100}%`,
                        }}
                      />
                    </span>
                    <small>{kind.meaning}</small>
                  </li>
                ))}
              </ul>
              <p className="context-note">
                Shares are of the {sentence(data.supplied, 'event')} that
                supplied a start reason.
              </p>
              <StartGroup
                noun="song"
                kind="track"
                minimum={data.minimum.songs}
                lists={data.songs}
                open={open}
              />
              <StartGroup
                noun="artist"
                kind="artist"
                minimum={data.minimum.artists}
                lists={data.artists}
                open={open}
              />
              <EvidenceTable
                summary={`Every recorded start reason (${sentence(
                  data.reasons.length + data.reasons_more.values,
                  'value',
                )})`}
                caption="Raw start reasons in this selection and how each is counted"
                rows={data.reasons.map((reason) => ({
                  name: reason.name,
                  label: kindLabel[reason.kind],
                  count: reason.count,
                }))}
                more={data.reasons_more}
                moreLabel={kindLabel.other}
              />
            </>
          )}
        </>
      )}
      <EntityDetailsDialog
        detail={detail}
        query={query}
        timezone={new URLSearchParams(query).get('timezone') || 'UTC'}
        onClose={() => setDetail(null)}
      />
    </div>
  );
}
