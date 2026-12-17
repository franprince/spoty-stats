import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, hours, number } from '../api';
import type { TrackGroupReview, TrackGroupSet } from '../shared/types';
import { Artwork, SpotifyLink } from './Artwork';
import { sentence } from './explore/format';
import './catalog-controls.css';

const PAGE_SIZE = 20;
export function TrackGrouping({ uri }: { uri?: string }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'suggestions' | 'groups'>('suggestions');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [selection, setSelection] = useState<{
    revision: number;
    groups: TrackGroupSet[];
  }>({ revision: -1, groups: [] });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const query = useQuery({
    queryKey: ['track-groups', uri ?? 'all'],
    queryFn: () =>
      api<TrackGroupReview>(
        `/api/track-groups${uri ? '?uri=' + encodeURIComponent(uri) : ''}`,
      ),
    enabled: open,
  });
  const data = query.data;
  const selected =
    selection.revision === data?.revision ? selection.groups : [];
  const term = search.normalize('NFC').trim().toLowerCase();
  const filtered = (data?.[mode] ?? []).filter((group) =>
    `${group.name} ${group.artist} ${group.album ?? ''} ${group.members.map((m) => m.uri).join(' ')}`
      .normalize('NFC')
      .toLowerCase()
      .includes(term),
  );
  const currentPage = Math.min(
    page,
    Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1),
  );
  const shown = filtered.slice(
    currentPage * PAGE_SIZE,
    (currentPage + 1) * PAGE_SIZE,
  );
  function toggle(group: TrackGroupSet) {
    if (!data) return;
    setSelection({
      revision: data.revision,
      groups: selected.some((item) => item.key === group.key)
        ? selected.filter((item) => item.key !== group.key)
        : [...selected, group],
    });
  }
  async function change(
    method: 'POST' | 'DELETE',
    group?: TrackGroupSet,
    member?: string,
  ) {
    if (!data || busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api('/api/track-groups', {
        method,
        body: JSON.stringify(
          method === 'POST'
            ? {
                revision: data.revision,
                groups: selected.map((item) => ({
                  key: item.key,
                  members: item.members.map((m) => m.key),
                })),
              }
            : {
                revision: data.revision,
                key: group!.key,
                ...(member ? { uri: member } : {}),
              },
        ),
      });
      setSelection({ revision: -1, groups: [] });
      if (method === 'POST') {
        setMode('groups');
        setPage(0);
      }
      await Promise.all(
        ['track-groups', 'report', 'entity', 'archive'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      setMessage(
        method === 'POST'
          ? 'Selected groups joined. Statistics now combine their IDs.'
          : member
            ? 'Track removed from the group. Statistics updated.'
            : 'Group undone. Its tracks are counted separately again.',
      );
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Could not update track groups.',
      );
      await query.refetch();
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className={
        uri
          ? 'metadata-controls track-grouping'
          : 'panel archive-wide track-grouping'
      }
    >
      <h2>{uri ? 'Join matching tracks' : 'Duplicate songs'}</h2>
      <p>
        Review tracks with matching artist, title and album names. Join selected
        groups to combine their statistics, with undo available.
      </p>
      <button onClick={() => setOpen(!open)} aria-expanded={open}>
        {open
          ? 'Hide track groups'
          : uri
            ? 'Review this track’s groups'
            : 'Review duplicate songs'}
      </button>
      {open && (
        <>
          <p className="muted">
            Counts below cover your whole archive. Report filters still apply to
            combined statistics. Different version names, missing albums and
            conflicting recorded identities are kept separate.
          </p>
          <div className="actions">
            <button
              aria-pressed={mode === 'suggestions'}
              onClick={() => {
                setMode('suggestions');
                setPage(0);
              }}
            >
              Suggestions{data ? ` (${number(data.suggestions.length)})` : ''}
            </button>
            <button
              aria-pressed={mode === 'groups'}
              onClick={() => {
                setMode('groups');
                setPage(0);
              }}
            >
              Joined groups{data ? ` (${number(data.groups.length)})` : ''}
            </button>
            <button
              disabled={busy || query.isFetching}
              onClick={() => void query.refetch()}
            >
              Refresh groups
            </button>
          </div>
          <label className="group-search">
            Find a song, artist or album
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
            />
          </label>
          {query.isPending && <p role="status">Loading track groups…</p>}
          {(error || query.error) && (
            <p className="error" role="alert">
              {error || query.error?.message}
            </p>
          )}
          {message && <p role="status">{message}</p>}
          {data &&
            selection.groups.length > 0 &&
            selection.revision !== data.revision && (
              <p role="status">
                The archive changed. Review and select the refreshed suggestions
                again.
              </p>
            )}
          {data && mode === 'suggestions' && (
            <div className="actions group-actions">
              <button
                disabled={busy || !shown.length}
                onClick={() =>
                  setSelection({
                    revision: data.revision,
                    groups: [
                      ...selected,
                      ...shown.filter(
                        (group) =>
                          !selected.some((item) => item.key === group.key),
                      ),
                    ],
                  })
                }
              >
                Select this page
              </button>
              <button
                disabled={busy || !selected.length}
                onClick={() =>
                  setSelection({ revision: data.revision, groups: [] })
                }
              >
                Clear selection
              </button>
              <button
                className="primary"
                disabled={busy || !selected.length}
                onClick={() => void change('POST')}
              >
                Join selected groups ({number(selected.length)})
              </button>
            </div>
          )}
          {busy && <p role="status">Updating track groups…</p>}
          {data && !filtered.length && (
            <p>
              {term
                ? 'No groups match your search.'
                : mode === 'suggestions'
                  ? 'No matching duplicates to review.'
                  : 'No joined groups yet.'}
            </p>
          )}
          {filtered.length > PAGE_SIZE && (
            <div className="actions">
              <button
                disabled={currentPage === 0 || busy}
                onClick={() => setPage(currentPage - 1)}
              >
                Previous groups
              </button>
              <span>
                Page {currentPage + 1} of{' '}
                {Math.ceil(filtered.length / PAGE_SIZE)}
              </span>
              <button
                disabled={
                  (currentPage + 1) * PAGE_SIZE >= filtered.length || busy
                }
                onClick={() => setPage(currentPage + 1)}
              >
                Next groups
              </button>
            </div>
          )}
          <div className="group-cards">
            {shown.map((group) => (
              <article key={group.key} className="group-card">
                <div className="group-card-heading">
                  {mode === 'suggestions' ? (
                    <label>
                      <input
                        type="checkbox"
                        checked={selected.some(
                          (item) => item.key === group.key,
                        )}
                        disabled={busy}
                        onChange={() => toggle(group)}
                      />
                      <span>
                        <strong>{group.name}</strong> · {group.artist} ·{' '}
                        {group.album}
                      </span>
                    </label>
                  ) : (
                    <h3>
                      {group.name} · {group.artist}
                    </h3>
                  )}
                  <span>
                    {sentence(
                      group.members.reduce(
                        (sum, member) => sum + member.count,
                        0,
                      ),
                      'combined event',
                    )}
                  </span>
                </div>
                <p className="muted">
                  {mode === 'suggestions'
                    ? 'Matching recorded album'
                    : 'Recorded album'}
                  : {group.album || 'Unknown'} · {group.members.length} Spotify
                  IDs
                </p>
                <ul className="group-members">
                  {group.members.map((member) => (
                    <li key={member.key}>
                      <Artwork item={member.catalog} name={member.name} />
                      <div>
                        <strong>{member.name}</strong>
                        <p>
                          {member.artist} ·{' '}
                          {member.album || 'Album not recorded'}
                        </p>
                        <p>
                          {sentence(member.count, 'event')} ·{' '}
                          {member.measured_events
                            ? `${hours(member.measured_ms)} hrs measured`
                            : 'Unknown listening time'}
                        </p>
                        <code>{member.uri?.replace('spotify:track:', '')}</code>
                        <SpotifyLink uri={member.uri} name={member.name} />
                        {mode === 'groups' && group.members.length > 2 && (
                          <button
                            disabled={busy}
                            onClick={() =>
                              void change('DELETE', group, member.key)
                            }
                          >
                            Separate this track
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
                {mode === 'groups' && (
                  <button
                    disabled={busy}
                    onClick={() => void change('DELETE', group)}
                  >
                    Undo this group
                  </button>
                )}
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
