import { lazy, Suspense, useState } from 'react';
import { AnalyticsSkeleton, QueryFeedback } from '../QueryFeedback';
import { useQuery } from '@tanstack/react-query';
import { AudioLines } from 'lucide-react';
import { api, number } from '../../api';
import type { ContextField } from '../../shared/explore';
import { sentence } from './format';
import './context/context.css';

const PlayStarts = lazy(() =>
  import('./context/PlayStarts').then((module) => ({
    default: module.PlayStarts,
  })),
);

const PlacesDevices = lazy(() =>
  import('./context/PlacesDevices').then((module) => ({
    default: module.PlacesDevices,
  })),
);

type Context = { eligible: number; fields: Record<string, ContextField> };
const views = [
  { id: 'details', label: 'Recorded details' },
  { id: 'starts', label: 'How plays started' },
  { id: 'places', label: 'Places and devices' },
] as const;
type View = (typeof views)[number]['id'];

export function ListeningContext({
  active,
  query,
}: {
  active: boolean;
  query: string;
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
      <section className="panel explore-panel explore-context">
        <header className="explore-panel-heading explore-heading-action">
          <div>
            <span className="explore-kicker">06 / BEHIND THE LISTEN</span>
            <h2>Listening context</h2>
            <p>
              See the details supplied by extended exports. These describe
              recorded events, not every listening session. Missing fields stay
              unknown.
            </p>
          </div>
          <AudioLines size={38} aria-hidden="true" />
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
          <Suspense fallback={<AnalyticsSkeleton label="Loading this view…" />}>
            {view === 'starts' && <PlayStarts query={query} />}
            {view === 'places' && <PlacesDevices query={query} />}
          </Suspense>
        )}
        {view === 'details' && context.data && (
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
        )}
      </section>
    </>
  );
}
