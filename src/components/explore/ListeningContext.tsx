import { Suspense, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Compass } from 'lucide-react';
import { AnalyticsSkeleton, QueryFeedback } from '../QueryFeedback';
import { api, number } from '../../api';
import { navigation } from '../../navigation';
import type { Filters } from '../../shared/types';
import type { ContextField } from '../../shared/explore';
import type { RecordedSpan } from '../filters/period-years';
import { sentence } from './format';
import { EmptySelectionState, ErrorBoundary, filtersFromQuery } from '../ui';
import { lazyWithRetry } from '../../lib/lazy-recovery';
import './context/context.css';

const PlayStarts = lazyWithRetry(
  () =>
    import('./context/PlayStarts').then((module) => ({
      default: module.PlayStarts,
    })),
  { key: 'context-play-starts' },
);

const PlacesDevices = lazyWithRetry(
  () =>
    import('./context/PlacesDevices').then((module) => ({
      default: module.PlacesDevices,
    })),
  { key: 'context-places-devices' },
);

type Context = { eligible: number; fields: Record<string, ContextField> };
const views = [
  { id: 'details', label: 'Recorded details' },
  { id: 'starts', label: 'How plays started' },
  { id: 'places', label: 'Places and devices' },
] as const;
type View = (typeof views)[number]['id'];

const contextCapabilities = navigation
  .find((item) => item.id === 'explore')!
  .sections.find((item) => item.id === 'context')!.view.filters;

export function ListeningContext({
  active,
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
  active: boolean;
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
  const [view, setView] = useState<View>('details');
  const context = useQuery({
    queryKey: ['explore-context', query],
    queryFn: () =>
      api<Context>('/api/explore/context?' + new URLSearchParams(query)),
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
      <section className="panel ui-section-body explore-panel explore-context">
        <header className="explore-panel-heading explore-heading-action">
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
          className="segmented context-views"
          role="group"
          aria-label="Listening context views"
        >
          {views.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={view === item.id}
              className={view === item.id ? 'selected' : ''}
              onClick={() => setView(item.id)}
            >
              {item.label}
            </button>
          ))}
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
                  onOpenImport={onOpenImport}
                  onAllHistory={onAllHistory}
                  onAnchorLatest={onAnchorLatest}
                  onClearMinimumMs={onClearMinimumMs}
                  onShowAllMusic={onShowAllMusic}
                  onResetFilters={onResetFilters}
                />
              )}
              {view === 'places' && (
                <PlacesDevices
                  query={query}
                  filters={filters}
                  archive={archive}
                  onOpenImport={onOpenImport}
                  onAllHistory={onAllHistory}
                  onAnchorLatest={onAnchorLatest}
                  onClearMinimumMs={onClearMinimumMs}
                  onShowAllMusic={onShowAllMusic}
                  onResetFilters={onResetFilters}
                />
              )}
            </Suspense>
          </ErrorBoundary>
        )}
        {view === 'details' &&
          context.data &&
          (context.data.eligible === 0 ? (
            <EmptySelectionState
              variant="inset"
              icon={<Compass size={30} aria-hidden="true" />}
              headingLevel={3}
              title="No extended-export events in this selection"
              filters={filters ?? filtersFromQuery(query)}
              capabilities={contextCapabilities}
              archive={archive}
              note="Only extended streaming-history exports supply these fields."
              onAllHistory={onAllHistory}
              onAnchorLatest={onAnchorLatest}
              onClearMinimumMs={onClearMinimumMs}
              onShowAllMusic={onShowAllMusic}
              onResetFilters={onResetFilters}
              onOpenData={onOpenImport}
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
                {Object.entries(context.data.fields).map(([name, field]) => (
                  <article key={name}>
                    <span className="explore-card-label">RECORDED SIGNAL</span>
                    <h3>{name.replaceAll('_', ' ')}</h3>
                    <p>
                      {sentence(field.supplied, 'event')} supplied this field ·{' '}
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
                              className="explore-context-track"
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
                  </article>
                ))}
              </div>
            </>
          ))}
      </section>
    </>
  );
}
