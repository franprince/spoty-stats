import { useQuery } from '@tanstack/react-query';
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
      <section className="panel explore-panel">
        <h2>Listening context</h2>
        <p>
          These fields come only from extended exports. They describe recorded
          events, not every listening session. Missing fields are unknown.
        </p>
        {context.data && (
          <>
            <p>
              {sentence(context.data.eligible, 'extended-export event')} in this
              selection
            </p>
            <div className="context-grid">
              {Object.entries(context.data.fields).map(([name, field]) => (
                <article key={name}>
                  <h3>{name.replace('_', ' ')}</h3>
                  <p>{sentence(field.supplied, 'event')} supplied this field</p>
                  {field.values.length ? (
                    <ul>
                      {field.values.map((item) => (
                        <li key={item.name}>
                          <span>{item.name}</span>
                          <strong>{number(item.count)}</strong>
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
