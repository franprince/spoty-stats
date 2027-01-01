import { Suspense, useLayoutEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AnalyticsSkeleton, QueryFeedback } from '../QueryFeedback';
import { api, number } from '../../api';
import type { ContextView } from '../../navigation';
import type { ContextField } from '../../shared/explore';
import { contextFieldLabel } from '../../shared/explore-context';
import { sentence } from './format';
import {
  ErrorBoundary,
  useHorizontalOverflow,
  type ActiveFilteredViewProps,
} from '../ui';
import { lazyWithRetry } from '../../lib/lazy-recovery';
import { routeLoaders } from '../../route-prefetch';
import { EvidenceTable } from './context/EvidenceTable';
import { ExtendedExportEmptyState } from './context/ExtendedExportEmptyState';
import './context/context.css';

const PlayStarts = lazyWithRetry(routeLoaders.contextPlayStarts, 'PlayStarts', {
  key: 'context-play-starts',
});

const PlacesDevices = lazyWithRetry(
  routeLoaders.contextPlacesDevices,
  'PlacesDevices',
  { key: 'context-places-devices' },
);

type Context = { eligible: number; fields: Record<string, ContextField> };
const views: ReadonlyArray<{ id: ContextView; label: string }> = [
  { id: 'details', label: 'Recorded details' },
  { id: 'starts', label: 'How plays started' },
  { id: 'places', label: 'Places and devices' },
];

export function ListeningContext({
  active,
  query,
  filters,
  archive,
  recovery,
  view: controlledView,
  onViewChange,
}: ActiveFilteredViewProps & {
  view?: ContextView;
  onViewChange?: (view: ContextView) => void;
}) {
  const [localView, setLocalView] = useState<ContextView>('details');
  const view = controlledView ?? localView;
  const selectView = (next: ContextView) => {
    if (controlledView === undefined) setLocalView(next);
    onViewChange?.(next);
  };
  const {
    ref: viewsRef,
    node: viewsNode,
    more: viewsMore,
  } = useHorizontalOverflow<HTMLDivElement>(view);

  useLayoutEffect(() => {
    const activeChip = viewsNode?.querySelector<HTMLElement>(
      '[aria-pressed="true"]',
    );
    if (!viewsNode || !activeChip) return;
    const maxScroll = Math.max(
      0,
      viewsNode.scrollWidth - viewsNode.clientWidth,
    );
    if (maxScroll > 0) {
      if (activeChip === viewsNode.firstElementChild) {
        if (viewsNode.scrollLeft > 0) {
          viewsNode.scrollTo?.({ left: 0 });
        }
        return;
      }
      if (activeChip === viewsNode.lastElementChild) {
        if (
          viewsNode.scrollLeft + viewsNode.clientWidth <
          viewsNode.scrollWidth
        ) {
          viewsNode.scrollTo?.({ left: maxScroll });
        }
        return;
      }
    }
    const frame = viewsNode.getBoundingClientRect();
    const box = activeChip.getBoundingClientRect();
    if (box.left >= frame.left && box.right <= frame.right) return;
    const left = box.left - frame.left + viewsNode.scrollLeft;
    viewsNode.scrollTo?.({
      left: Math.max(0, left - (frame.width - box.width) / 2),
    });
  }, [viewsNode, view]);
  const context = useQuery({
    queryKey: ['explore-context', query],
    queryFn: ({ signal }) =>
      api<Context>('/api/explore/context?' + new URLSearchParams(query), {
        signal,
      }),
    enabled: active && view === 'details',
  });
  if (!active) return null;
  return (
    <>
      <QueryFeedback
        query={context}
        label="Reading your archive…"
        layout="cards"
        enabled={view === 'details'}
      />
      <section className="ui-panel ui-section-body is-tool explore-context">
        <header className="ui-panel-tool-head is-action">
          <div>
            <h2 className="sr-only">Listening context</h2>
            <p>
              See the details supplied by extended exports. These describe
              recorded events, not every listening session. Missing fields stay
              unknown.
            </p>
          </div>
        </header>
        <div
          className="ui-overflow-fade-frame context-views-frame"
          data-more-start={viewsMore.start ? '' : undefined}
          data-more-end={viewsMore.end ? '' : undefined}
        >
          <div
            ref={viewsRef}
            className="ui-chips is-segmented context-views"
            role="group"
            aria-label="Listening context views"
          >
            {views.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={view === item.id}
                className="ui-chip"
                onClick={() => selectView(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        {view !== 'details' && (
          <ErrorBoundary tier="widget" name="This view" resetKey={view}>
            <Suspense
              fallback={<AnalyticsSkeleton label="Loading this view…" />}
            >
              {view === 'starts' && (
                <PlayStarts
                  query={query}
                  filters={filters}
                  archive={archive}
                  recovery={recovery}
                />
              )}
              {view === 'places' && (
                <PlacesDevices
                  query={query}
                  filters={filters}
                  archive={archive}
                  recovery={recovery}
                />
              )}
            </Suspense>
          </ErrorBoundary>
        )}
        {view === 'details' &&
          context.data &&
          (context.data.eligible === 0 ? (
            <ExtendedExportEmptyState
              query={query}
              filters={filters}
              archive={archive}
              note="Only extended streaming-history exports supply these fields."
              recovery={recovery}
            />
          ) : (
            <>
              <div className="explore-reference">
                <strong>
                  {sentence(context.data.eligible, 'extended-export event')}
                </strong>{' '}
                in this selection
              </div>
              <div className="context-grid">
                {Object.entries(context.data.fields).map(([name, field]) => {
                  const heading = contextFieldLabel(name);
                  const rawCount =
                    (field.raw?.length ?? 0) + (field.raw_more?.values ?? 0);
                  return (
                    <article key={name}>
                      <span className="ui-kicker is-accent">
                        RECORDED SIGNAL
                      </span>
                      <h3>{heading}</h3>
                      <p>
                        {sentence(field.supplied, 'event')} supplied this field
                        ·{' '}
                        {sentence(
                          Math.max(0, context.data!.eligible - field.supplied),
                          'event',
                        )}{' '}
                        unknown
                      </p>
                      {field.values.length ? (
                        <ul>
                          {field.values.map((item) => (
                            <li key={item.name}>
                              <div>
                                <span>{item.name}</span>
                                <strong>{number(item.count)}</strong>
                              </div>
                              <span
                                className="ui-meter"
                                role="img"
                                aria-label={`${item.name}: ${number(item.count)} events`}
                              >
                                <span
                                  style={{
                                    width: `${Math.max(3, (item.count / Math.max(1, field.supplied)) * 100)}%`,
                                  }}
                                />
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p>No values supplied.</p>
                      )}
                      {field.raw && field.raw.length > 0 && (
                        <EvidenceTable
                          summary={`Show raw export values (${number(rawCount)})`}
                          caption={`Raw ${heading.toLowerCase()} export values in this selection and how each is counted`}
                          rows={field.raw}
                          more={field.raw_more ?? { values: 0, events: 0 }}
                          moreLabel="Grouped by the same rules"
                        />
                      )}
                    </article>
                  );
                })}
              </div>
            </>
          ))}
      </section>
    </>
  );
}
