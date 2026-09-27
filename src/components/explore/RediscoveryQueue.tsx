import { useQuery } from '@tanstack/react-query';
import { api, number } from '../../api';
import type { RediscoveryItem } from '../../shared/explore';

function downloadUris(items: RediscoveryItem[]) {
  const uris = [
    ...new Set(
      items
        .map((item) => item.uri)
        .filter(
          (uri): uri is string =>
            !!uri && /^spotify:track:[a-zA-Z0-9]{22}$/.test(uri),
        ),
    ),
  ];
  const blob = new Blob([uris.join('\n') + '\n'], {
    type: 'text/plain;charset=utf-8',
  });
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = 'rediscovery-spotify-uris.txt';
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export function RediscoveryQueue({
  active,
  query,
}: {
  active: boolean;
  query: string;
}) {
  const rediscovery = useQuery({
    queryKey: ['explore-rediscovery', query],
    queryFn: () =>
      api<{ anchor: string | null; items: RediscoveryItem[] }>(
        '/api/explore/rediscovery?' + new URLSearchParams(query),
      ),
    enabled: active,
  });
  if (!active) return null;
  return (
    <>
      {rediscovery.error && (
        <p className="error" role="alert">
          {rediscovery.error.message}
        </p>
      )}
      {rediscovery.isPending && <p role="status">Reading your archive…</p>}
      <section className="panel explore-panel">
        <h2>Rediscovery queue</h2>
        <p>
          Tracks with at least three counted plays and no counted play for 90
          days before your latest recorded music day. The full music archive is
          used, independent of the dashboard date and minimum-duration filters.
          This is a suggestion from your archive, not a Spotify recommendation.
        </p>
        {rediscovery.data && (
          <>
            <p>
              Reference day: {rediscovery.data.anchor ?? 'No recorded music'}
            </p>
            {!!rediscovery.data.items.length && (
              <button onClick={() => downloadUris(rediscovery.data!.items)}>
                Download Spotify URI list
              </button>
            )}
            {rediscovery.data.items.length ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Track</th>
                      <th>Recorded plays</th>
                      <th>Last heard</th>
                      <th>Days away</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rediscovery.data.items.map((item) => (
                      <tr key={item.key}>
                        <td>
                          {item.uri?.match(
                            /^spotify:track:([a-zA-Z0-9]{22})$/,
                          ) ? (
                            <a
                              href={`https://open.spotify.com/track/${item.uri.slice(14)}`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {item.title}
                            </a>
                          ) : (
                            item.title
                          )}
                          <span className="subtext">{item.artist}</span>
                        </td>
                        <td>{number(item.plays)}</td>
                        <td>{item.last_day}</td>
                        <td>{number(item.days_away)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>No former favorites meet this rule yet.</p>
            )}
            <p className="muted">
              The download includes only tracks with valid Spotify URIs. Local
              or unresolved tracks remain visible above.
            </p>
          </>
        )}
      </section>
    </>
  );
}
