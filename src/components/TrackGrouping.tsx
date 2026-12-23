import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, hours, number } from '../api';
import { useDebouncedValue, useRetainedQuery } from '../retained-query';
import type { TrackGroupReview, TrackGroupSet } from '../shared/types';
import { Artwork, SpotifyLink } from './Artwork';
import { sentence } from './explore/format';
import { Button, Empty, InlineConfirm, SearchField } from './ui';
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
  const debouncedSearch = useDebouncedValue(
    search.normalize('NFC').trim().toLowerCase(),
  );
  const params = new URLSearchParams({
    mode,
    page: String(page),
    limit: String(PAGE_SIZE),
  });
  if (uri) params.set('uri', uri);
  if (debouncedSearch) params.set('search', debouncedSearch);
  const query = useRetainedQuery<TrackGroupReview>({
    queryKey: [
      'track-groups',
      uri ?? 'all',
      mode,
      page,
      PAGE_SIZE,
      debouncedSearch,
    ],
    path: `/api/track-groups?${params.toString()}`,
    enabled: open,
  });
  const data = query.data;
  // Retained data keeps page and search changes steady, but after a mode switch
  // it belongs to the other list: show loading rather than its cards or pager.
  const [settled, setSettled] = useState<{
    data: TrackGroupReview;
    mode: typeof mode;
  } | null>(null);
  if (data && !query.isPlaceholderData && settled?.data !== data)
    setSettled({ data, mode });
  const switchingMode =
    query.isPlaceholderData &&
    (settled?.data !== data || settled?.mode !== mode);
  const selected =
    selection.revision === data?.revision ? selection.groups : [];
  const shown = (!switchingMode && data?.[mode]) || [];
  const suggestionsTotal =
    data?.suggestions_total ?? data?.suggestions.length ?? 0;
  const groupsTotal = data?.groups_total ?? data?.groups.length ?? 0;
  const filteredTotal = data?.filtered_total ?? shown.length;
  const pageSize = data?.limit ?? PAGE_SIZE;
  const currentPage = data?.page ?? page;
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
          : 'ui-panel archive-wide track-grouping'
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
          <p className="ui-muted">
            Counts below cover your whole archive. Report filters still apply to
            combined statistics. Different version names, missing albums and
            conflicting recorded identities are kept separate.
          </p>
          <div className="ui-actions">
            <button
              aria-pressed={mode === 'suggestions'}
              onClick={() => {
                setMode('suggestions');
                setPage(0);
              }}
            >
              Suggestions{data ? ` (${number(suggestionsTotal)})` : ''}
            </button>
            <button
              aria-pressed={mode === 'groups'}
              onClick={() => {
                setMode('groups');
                setPage(0);
              }}
            >
              Joined groups{data ? ` (${number(groupsTotal)})` : ''}
            </button>
            <button
              disabled={busy || query.isFetching}
              onClick={() => void query.refetch()}
            >
              Refresh groups
            </button>
          </div>
          <SearchField
            className="group-search"
            label="Find a song, artist or album"
            value={search}
            onChange={(value) => {
              setSearch(value);
              setPage(0);
            }}
          />
          {(query.isPending || switchingMode) && (
            <p role="status">Loading track groups…</p>
          )}
          {(error || query.error) && (
            <p className="ui-notice is-error" role="alert">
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
            <div className="ui-actions">
              <button
                disabled={busy || query.isPlaceholderData || !shown.length}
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
                className="ui-button is-primary"
                disabled={busy || !selected.length}
                onClick={() => void change('POST')}
              >
                Join selected groups ({number(selected.length)})
              </button>
            </div>
          )}
          {busy && <p role="status">Updating track groups…</p>}
          {data &&
            !query.isPlaceholderData &&
            !filteredTotal &&
            (debouncedSearch ? (
              <Empty
                title="No groups match your search."
                action={
                  <Button
                    variant="primary"
                    onClick={() => {
                      setSearch('');
                      setPage(0);
                    }}
                  >
                    Clear search
                  </Button>
                }
              />
            ) : (
              <p>
                {mode === 'suggestions'
                  ? 'No matching duplicates to review.'
                  : 'No joined groups yet.'}
              </p>
            ))}
          {!switchingMode && filteredTotal > pageSize && (
            <div className="ui-actions">
              <button
                disabled={currentPage === 0 || busy}
                onClick={() => setPage(currentPage - 1)}
              >
                Previous groups
              </button>
              <span>
                Page {currentPage + 1} of {Math.ceil(filteredTotal / pageSize)}
              </span>
              <button
                disabled={(currentPage + 1) * pageSize >= filteredTotal || busy}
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
                <p className="ui-muted">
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
                          <InlineConfirm
                            triggerLabel="Separate this track"
                            prompt={`Separate ${member.name} from this group?`}
                            description="This Spotify ID will be counted as its own track again. The remaining tracks stay grouped."
                            confirmLabel="Separate track"
                            pendingLabel="Separating…"
                            disabled={busy}
                            resetKey={`${data?.revision ?? ''}:${mode}`}
                            onConfirm={() =>
                              change('DELETE', group, member.key)
                            }
                          />
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
                {mode === 'groups' && (
                  <InlineConfirm
                    triggerLabel="Undo this group"
                    prompt={`Undo the ${group.name} group?`}
                    description="Its tracks will be separated and counted individually again."
                    confirmLabel="Confirm undo"
                    pendingLabel="Undoing…"
                    disabled={busy}
                    resetKey={`${data?.revision ?? ''}:${mode}`}
                    onConfirm={() => change('DELETE', group)}
                  />
                )}
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
