import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { useDebouncedValue, useRetainedQuery } from '../retained-query';
import type { ArtistConfiguration, ArtistEntry } from '../shared/artists';
import type { CatalogItem } from '../shared/types';
import { Artwork, SpotifyLink } from './Artwork';
import { sentence } from './explore/format';
import { Button, Empty, Field, InlineConfirm, Input, SearchField } from './ui';
import './catalog-controls.css';

export function ArtistOptions({
  config,
  changed,
}: {
  config: ArtistConfiguration;
  changed: (key: string, undone: boolean) => void;
}) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [artistId, setArtistId] = useState('');
  const [groupOpen, setGroupOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [name, setName] = useState(config.name);
  const [members, setMembers] = useState<ArtistEntry[]>(config.members);
  const isOriginalMember = (key: string) =>
    config.members.some((m) => m.key === key);
  const originalMemberCount = members.filter((m) =>
    isOriginalMember(m.key),
  ).length;
  const canRemoveMember = (member: ArtistEntry) => {
    if (!isOriginalMember(member.key)) return true;
    return (
      Boolean(config.group) && members.length > 2 && originalMemberCount > 1
    );
  };
  const debouncedSearch = useDebouncedValue(search.trim());
  const review = useRetainedQuery<{ total: number; entries: ArtistEntry[] }>({
    queryKey: ['artist-entries', debouncedSearch],
    path: `/api/artists?search=${encodeURIComponent(debouncedSearch)}`,
    enabled: groupOpen,
  });
  const availableEntries =
    review.data?.entries.filter(
      (entry) => !members.some((m) => m.key === entry.key),
    ) ?? [];
  const truncated = Boolean(
    review.data && review.data.total > review.data.entries.length,
  );
  async function save(
    path: string,
    body: Record<string, unknown>,
    remove = false,
  ) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await api<{ key: string }>(path, {
        method: remove ? 'DELETE' : 'POST',
        body: JSON.stringify({
          ...body,
          key: config.key,
          revision: config.revision,
        }),
      });
      changed(result.key, remove && path === '/api/artist-groups');
      setMessage(remove ? 'Artist option removed.' : 'Artist option saved.');
      await client.invalidateQueries();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Could not save artist options.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="artist-options">
      <h3>Artist options</h3>
      <details>
        <summary>Choose metadata profile</summary>
        <p>
          Choose which Spotify profile supplies artwork and details. This choice
          does not combine listening counts.
        </p>
        {config.profile && (
          <p className="ui-notice">
            Selected profile: <code>{config.profile.artist_id}</code>
          </p>
        )}
        {config.candidates.length > 0 ? (
          <ul className="artist-candidates">
            {config.candidates.map((candidate) => (
              <li key={candidate.id}>
                <Artwork item={candidate} name={candidate.name} artist />
                <div>
                  <strong>{candidate.name}</strong>
                  <SpotifyLink
                    item={candidate}
                    name={candidateLinkName(config.candidates, candidate)}
                  />
                </div>
                <button
                  disabled={busy || config.profile?.artist_id === candidate.id}
                  onClick={() =>
                    void save('/api/artists/profile', { id: candidate.id })
                  }
                >
                  {config.profile?.artist_id === candidate.id
                    ? 'Selected'
                    : 'Use this profile'}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p>
            No candidate profiles are saved. You can supply an exact artist link
            below.
          </p>
        )}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save('/api/artists/profile', { id: artistId });
          }}
        >
          <Field label="Spotify artist link, URI or ID">
            <Input
              value={artistId}
              onChange={(event) => setArtistId(event.target.value)}
              placeholder="https://open.spotify.com/artist/…"
            />
          </Field>
          <div className="ui-actions">
            <button disabled={busy || !artistId.trim()}>
              Save metadata profile
            </button>
            {config.profile && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void save('/api/artists/profile', {}, true)}
              >
                Use automatic matching
              </button>
            )}
          </div>
        </form>
        <p className="ui-muted">
          After choosing a profile, use the artwork and detail controls below. A
          selection is your own correction; it is not a verified Spotify match.
        </p>
      </details>
      <details
        onToggle={(event) => {
          const open = event.currentTarget.open;
          setGroupOpen(open);
          if (!open) {
            void client.cancelQueries({ queryKey: ['artist-entries'] });
          }
        }}
      >
        <summary>
          {config.group
            ? 'Manage combined artist entries'
            : 'Combine artist entries'}
        </summary>
        <p>
          Optionally count different credited names as one music artist in this
          archive. Choose the entries and display name. Original history credits
          stay available.
        </p>
        <Field label="Artist display name">
          <Input
            value={name}
            maxLength={300}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <h4>
          Selected entries ·{' '}
          {sentence(
            members.reduce((sum, member) => sum + member.count, 0),
            'event',
          )}
        </h4>
        <p className="ui-muted">
          Counts cover all recorded music, before date and duration filters.
          Only selected entries will be combined.
        </p>
        <ul className="artist-members">
          {members.map((member) => (
            <li key={member.key}>
              <span>
                {member.name} · {sentence(member.count, 'event')}
              </span>
              {canRemoveMember(member) && (
                <button
                  disabled={busy}
                  aria-label={`Remove ${member.name}`}
                  onClick={() =>
                    setMembers(members.filter((m) => m.key !== member.key))
                  }
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
        {config.group && members.length <= 2 && (
          <p className="ui-muted">
            A group needs at least 2 entries. To separate them completely, use
            Undo artist group below.
          </p>
        )}
        <SearchField
          label="Find another artist entry"
          value={search}
          onChange={setSearch}
          placeholder="Search credited artist names"
        />
        {review.isLoading && <p role="status">Loading artist entries…</p>}
        {review.error && <p role="alert">{review.error.message}</p>}
        {availableEntries.length > 0 && (
          <>
            <ul className="artist-members artist-search-results">
              {availableEntries.map((entry) => {
                const groupedElsewhere =
                  Boolean(entry.group_key) &&
                  entry.group_key !== config.group?.key;
                return (
                  <li key={entry.key}>
                    <span>
                      {entry.name} · {sentence(entry.count, 'event')}
                    </span>
                    <button
                      disabled={
                        busy || groupedElsewhere || members.length >= 100
                      }
                      aria-label={`Add ${entry.name}`}
                      onClick={() => setMembers([...members, entry])}
                    >
                      {groupedElsewhere ? 'Already grouped' : 'Add'}
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="ui-muted artist-search-summary">
              {truncated
                ? sentence(
                    availableEntries.length,
                    'entry shown',
                    'entries shown',
                  )
                : sentence(
                    availableEntries.length,
                    'matching entry',
                    'matching entries',
                  )}
              {availableEntries.length > 4 ? ' · Scroll to view more' : ''}
            </p>
          </>
        )}
        {truncated && (
          <p>
            Showing the first 100 matches. Refine your search to find another
            entry.
          </p>
        )}
        {review.data &&
          !review.isPlaceholderData &&
          review.data.total === 0 &&
          (debouncedSearch ? (
            <Empty
              title="No artist entries match this search."
              action={
                <Button variant="primary" onClick={() => setSearch('')}>
                  Clear search
                </Button>
              }
            />
          ) : (
            <p>No artist entries match this search.</p>
          ))}
        <div className="ui-actions">
          <button
            disabled={busy || members.length < 2 || !name.trim()}
            onClick={() =>
              void save('/api/artist-groups', {
                name,
                members: members.map((m) => m.key),
              })
            }
          >
            {config.group ? 'Save artist group' : 'Combine selected entries'}
          </button>
          {config.group && (
            <InlineConfirm
              triggerLabel="Undo artist group"
              prompt={`Undo the ${config.group.name} group?`}
              description="Entries will separate back into individual artists. Any saved group metadata profile and artist origin will be deleted."
              confirmLabel="Confirm undo"
              pendingLabel="Undoing…"
              disabled={busy}
              resetKey={`${config.key}:${config.revision}`}
              onConfirm={() => save('/api/artist-groups', {}, true)}
            />
          )}
        </div>
        <p className="ui-muted">
          You can undo the group here. After combining entries, choose the
          metadata profile for the combined artist above. Spotify profiles are
          unchanged.
        </p>
      </details>
      {busy && <p role="status">Saving artist options…</p>}
      {error && (
        <p className="ui-notice is-error" role="alert">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}

/** Same-named candidates get their place among them, so each link's name is unique. */
function candidateLinkName(
  candidates: readonly CatalogItem[],
  candidate: CatalogItem,
) {
  const namesakes = candidates.filter((item) => item.name === candidate.name);
  if (namesakes.length < 2) return candidate.name;
  return `${candidate.name} (profile ${namesakes.indexOf(candidate) + 1} of ${namesakes.length})`;
}
