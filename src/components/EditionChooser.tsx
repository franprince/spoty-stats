import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import type { CatalogItem } from '../shared/types';
import { Artwork, SpotifyLink } from './Artwork';
import './catalog-controls.css';

export function EditionChooser({
  name,
  artist,
  candidates,
  selected,
}: {
  name: string;
  artist: string;
  candidates: CatalogItem[];
  selected?: string;
}) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function choose(id?: string) {
    setBusy(true);
    setMessage('');
    try {
      await api('/api/metadata/association', {
        method: id ? 'POST' : 'DELETE',
        body: JSON.stringify({ name, artist, id }),
      });
      await client.invalidateQueries();
      setMessage(
        id
          ? 'Display edition saved. Listening history is unchanged.'
          : 'Display association removed.',
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Could not save edition.',
      );
    } finally {
      setBusy(false);
    }
  }
  if (!candidates.length && !selected)
    return (
      <section className="metadata-controls">
        <h3>Choose a display edition</h3>
        <p>
          No matching edition is saved in your local catalog. Matching allows
          Unicode compatibility variants, such as full-width punctuation.
          Spotify catalog search is not available in this chooser yet.
        </p>
      </section>
    );
  return (
    <section className="metadata-controls">
      <h3>Choose a display edition</h3>
      <p>
        This export saved names without a Spotify ID. Choose which edition
        supplies artwork and catalog details for these name-only entries. This
        does not identify the edition originally played or merge listening
        statistics.
      </p>
      {selected && <p>Manual display association saved.</p>}
      <ul className="edition-list">
        {candidates.map((candidate) => (
          <li key={candidate.id}>
            <Artwork item={candidate} name={candidate.name} />
            <div>
              <strong>{candidate.album || 'Album not saved'}</strong>
              <p>
                {candidate.name} · {candidate.artist}
              </p>
              <p className="muted">
                {candidate.release_date || 'Release date not saved'} ·{' '}
                {candidate.id}
              </p>
              <SpotifyLink item={candidate} />
              <button
                disabled={busy || selected === candidate.id}
                onClick={() => void choose(candidate.id)}
              >
                {selected === candidate.id
                  ? 'Selected edition'
                  : 'Use this edition'}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {selected && (
        <button disabled={busy} onClick={() => void choose()}>
          Remove display association
        </button>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
