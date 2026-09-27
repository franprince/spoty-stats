import { useQuery } from '@tanstack/react-query';
import { AudioLines } from 'lucide-react';
import { api, number } from '../../api';
import type { ContextField } from '../../shared/explore';
import { sentence } from './format';

type Context = { eligible: number; fields: Record<string, ContextField> };

export function ListeningContext({
  active,
  query,
}: {
  active: boolean;
  query: string;
}) {
  const context = useQuery({
    queryKey: ['explore-context', query],
    queryFn: () =>
      api<Context>('/api/explore/context?' + new URLSearchParams(query)),
    enabled: active,
  });
  if (!active) return null;
  return (
    <>
      {context.error && (
        <p className="error" role="alert">
          {context.error.message}
        </p>
      )}
      {context.isPending && <p role="status">Reading your archive…</p>}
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
        {context.data && (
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
