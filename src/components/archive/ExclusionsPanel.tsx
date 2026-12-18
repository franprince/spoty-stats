import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { EyeOff, RotateCcw } from 'lucide-react';
import { refreshAfterExclusion } from '../../analytics-queries';
import { api, number } from '../../api';
import type { ListeningExclusion } from '../../shared/exclusions';
import { QueryFeedback } from '../QueryFeedback';

export function ExclusionsPanel() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['exclusions'],
    queryFn: () => api<{ exclusions: ListeningExclusion[] }>('/api/exclusions'),
  });
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const exclusions = query.data?.exclusions ?? [];
  const term = search.trim().toLocaleLowerCase();
  const visible = exclusions.filter((entry) =>
    [entry.name, entry.artist, ...entry.members]
      .join(' ')
      .toLocaleLowerCase()
      .includes(term),
  );
  async function remove(entry: ListeningExclusion) {
    setBusy(entry.id);
    setError('');
    setMessage('');
    try {
      await api('/api/exclusions', {
        method: 'DELETE',
        body: JSON.stringify({ id: entry.id }),
      });
      setMessage(
        `Removed the exclusion for ${entry.name}. Other matching exclusions still apply.`,
      );
      await refreshAfterExclusion(client);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Could not remove the exclusion.',
      );
    } finally {
      setBusy(null);
    }
  }
  return (
    <section
      className="ui-panel archive-wide"
      aria-labelledby="exclusions-heading"
    >
      <div className="ui-panel-heading is-section">
        <h2 id="exclusions-heading">
          <EyeOff size={22} aria-hidden="true" /> Exclusions
        </h2>
        {query.data && (
          <span className="ui-badge">
            {number(exclusions.length)} excluded entries
          </span>
        )}
      </div>
      <p>
        Excluded songs and artists stay in your archive but are ignored in
        listening calculations. Open a song or artist’s details and choose
        Exclude to add one.
      </p>
      <QueryFeedback query={query} label="Loading exclusions…" layout="table" />
      {error && (
        <p className="ui-notice is-error" role="alert">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {query.data && !exclusions.length && (
        <p className="ui-empty-note">No songs or artists excluded.</p>
      )}
      {!!exclusions.length && (
        <>
          <label className="ui-search">
            Search exclusions
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Song or artist"
            />
          </label>
          {!visible.length && (
            <p className="ui-empty-note">No exclusions match your search.</p>
          )}
          <div className="ui-table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Excluded entry</th>
                  <th>Scope</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((entry) => (
                  <tr key={entry.id}>
                    <td>
                      <strong>{entry.name}</strong>
                      <span className="ui-table-subtext">
                        {entry.kind === 'track'
                          ? 'Song · ' + entry.artist
                          : 'Artist'}
                      </span>
                      <span className="ui-table-subtext">
                        Excluded{' '}
                        {new Date(entry.created_at).toLocaleDateString()}
                      </span>
                    </td>
                    <td>
                      <details>
                        <summary>
                          {entry.members.length}{' '}
                          {entry.kind === 'track' ? 'track' : 'artist'}{' '}
                          {entry.members.length === 1
                            ? 'identity'
                            : 'identities'}
                        </summary>
                        <ul>
                          {entry.members.map((member) => (
                            <li
                              key={member}
                              style={{ overflowWrap: 'anywhere' }}
                            >
                              {member}
                            </li>
                          ))}
                        </ul>
                      </details>
                    </td>
                    <td>
                      <button
                        disabled={busy !== null}
                        onClick={() => void remove(entry)}
                        aria-label={`Remove exclusion for ${entry.name}`}
                      >
                        <RotateCcw size={16} aria-hidden="true" />{' '}
                        {busy === entry.id ? 'Removing…' : 'Remove exclusion'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
