import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import type { Report } from '../../shared/types';
import type { LifeChapter } from '../../shared/explore';
import { measured, sentence } from './format';

const emptyDraft = { id: '', title: '', note: '', from_day: '', to_day: '' };

export function LifeChapters({
  active,
  query,
}: {
  active: boolean;
  query: string;
}) {
  const client = useQueryClient();
  const [draft, setDraft] = useState(emptyDraft);
  const [selectedChapter, setSelectedChapter] = useState('');
  const [chapterError, setChapterError] = useState('');
  const [saving, setSaving] = useState(false);
  const chapters = useQuery({
    queryKey: ['chapters'],
    queryFn: () => api<{ chapters: LifeChapter[] }>('/api/chapters'),
    enabled: active,
  });
  const activeChapter = chapters.data?.chapters.find(
    (item) => item.id === selectedChapter,
  );
  const chapterQuery = new URLSearchParams(query);
  if (activeChapter) {
    chapterQuery.set('range', 'custom');
    chapterQuery.set('from', activeChapter.from_day);
    chapterQuery.set('to', activeChapter.to_day);
  }
  const chapterReport = useQuery({
    queryKey: ['chapter-report', chapterQuery.toString()],
    queryFn: () => api<Report>('/api/report?' + chapterQuery),
    enabled: active && !!activeChapter,
  });
  async function saveChapter() {
    setSaving(true);
    setChapterError('');
    try {
      const saved = await api<LifeChapter>('/api/chapters', {
        method: 'POST',
        body: JSON.stringify({ ...draft, id: draft.id || undefined }),
      });
      setDraft(emptyDraft);
      setSelectedChapter(saved.id);
      await client.invalidateQueries({ queryKey: ['chapters'] });
    } catch (error) {
      setChapterError(
        error instanceof Error ? error.message : 'Could not save chapter.',
      );
    } finally {
      setSaving(false);
    }
  }
  async function removeChapter(id: string) {
    setSaving(true);
    setChapterError('');
    try {
      await api('/api/chapters', {
        method: 'DELETE',
        body: JSON.stringify({ id }),
      });
      if (selectedChapter === id) setSelectedChapter('');
      setDraft(emptyDraft);
      await client.invalidateQueries({ queryKey: ['chapters'] });
    } catch (error) {
      setChapterError(
        error instanceof Error ? error.message : 'Could not delete chapter.',
      );
    } finally {
      setSaving(false);
    }
  }
  if (!active) return null;
  return (
    <>
      {chapters.error && (
        <p className="error" role="alert">
          {chapters.error.message}
        </p>
      )}
      {chapters.isPending && <p role="status">Reading your archive…</p>}
      <section className="panel explore-panel">
        <h2>Life chapters</h2>
        <p>
          Name a period of your life. Notes are private and included in a full
          archive backup.
        </p>
        <div className="chapter-editor">
          <label>
            Chapter name{' '}
            <input
              maxLength={100}
              value={draft.title}
              onChange={(event) =>
                setDraft({ ...draft, title: event.target.value })
              }
              placeholder="A new city, a new soundtrack"
            />
          </label>
          <label>
            From{' '}
            <input
              type="date"
              value={draft.from_day}
              onChange={(event) =>
                setDraft({ ...draft, from_day: event.target.value })
              }
            />
          </label>
          <label>
            Through{' '}
            <input
              type="date"
              value={draft.to_day}
              onChange={(event) =>
                setDraft({ ...draft, to_day: event.target.value })
              }
            />
          </label>
          <label className="chapter-note">
            Private note{' '}
            <textarea
              maxLength={2000}
              rows={3}
              value={draft.note}
              onChange={(event) =>
                setDraft({ ...draft, note: event.target.value })
              }
            />
          </label>
          <div className="actions">
            <button
              className="primary"
              disabled={
                saving ||
                !draft.title.trim() ||
                !draft.from_day ||
                !draft.to_day
              }
              onClick={() => void saveChapter()}
            >
              {draft.id ? 'Save changes' : 'Add chapter'}
            </button>
            {draft.id && (
              <button onClick={() => setDraft(emptyDraft)}>Cancel edit</button>
            )}
          </div>
        </div>
        {chapterError && (
          <p role="alert" className="error">
            {chapterError}
          </p>
        )}
        {chapters.data?.chapters.length === 0 && (
          <p>No chapters yet. Add a period above to get started.</p>
        )}
        <div className="chapter-list">
          {chapters.data?.chapters.map((item) => (
            <article key={item.id}>
              <button
                className="name-button"
                onClick={() => setSelectedChapter(item.id)}
              >
                {item.title}
              </button>
              <span>
                {item.from_day} to {item.to_day}
              </span>
              {item.note && <p>{item.note}</p>}
              <div className="actions">
                <button
                  onClick={() =>
                    setDraft({
                      id: item.id,
                      title: item.title,
                      note: item.note,
                      from_day: item.from_day,
                      to_day: item.to_day,
                    })
                  }
                >
                  Edit
                </button>
                <button
                  disabled={saving}
                  onClick={() => void removeChapter(item.id)}
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
        </div>
        {activeChapter && (
          <div className="chapter-detail">
            <h3>{activeChapter.title} in your archive</h3>
            {chapterReport.isPending ? (
              <p>Calculating chapter…</p>
            ) : chapterReport.data ? (
              <>
                <p>
                  {sentence(chapterReport.data.summary.events, 'event')} ·{' '}
                  {measured(chapterReport.data.summary.measured_ms)}
                </p>
                <p>
                  Leading artists:{' '}
                  {chapterReport.data.artists
                    .slice(0, 5)
                    .map((artist) => artist.name)
                    .join(', ') || 'None recorded'}
                </p>
              </>
            ) : (
              <p role="alert">{chapterReport.error?.message}</p>
            )}
          </div>
        )}
      </section>
    </>
  );
}
