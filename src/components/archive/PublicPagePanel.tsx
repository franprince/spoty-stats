import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import type { PublicPageState } from '../../shared/public-page';
import { Button, Checkbox, Input } from '../ui';
import '../query-feedback.css';

const queryKey = ['public-page'];
const json = (body: unknown): RequestInit => ({
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export function PublicPagePanel({ refreshMs = 3000 }: { refreshMs?: number }) {
  const client = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState<'done' | 'manual' | null>(null);
  const query = useQuery({
    queryKey,
    queryFn: () => api<PublicPageState>('/api/public-page'),
    refetchInterval: (current) => {
      const data = current.state.data;
      return data?.available && data.enabled && !data.built_at && !data.empty
        ? refreshMs
        : false;
    },
  });
  const state = query.data;
  const change = useMutation({
    mutationFn: (request: () => Promise<PublicPageState>) => request(),
    onSuccess: (next) => client.setQueryData(queryKey, next),
  });
  const link = state?.path ? location.origin + state.path : null;

  function setEnabled(enabled: boolean) {
    setCopied(null);
    setConfirming(false);
    change.mutate(() =>
      api<PublicPageState>('/api/public-page', json({ enabled })),
    );
  }
  function replace() {
    setCopied(null);
    setConfirming(false);
    change.mutate(() =>
      api<PublicPageState>('/api/public-page/link', { method: 'POST' }),
    );
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(link!);
      setCopied('done');
    } catch {
      setCopied('manual');
    }
  }

  return (
    <section className="panel archive-wide" aria-labelledby="public-page-title">
      <h2 id="public-page-title">Public page</h2>
      {!state && !query.error && <p role="status">Loading public page…</p>}
      {query.error && !query.isFetching && (
        <div className="query-error error" role="alert">
          <div>
            <strong>
              {state
                ? "Couldn't update the public page. Showing the last known state."
                : "Couldn't load the public page."}
            </strong>
            <span>{query.error.message}</span>
          </div>
          <Button onClick={() => void query.refetch()}>Try again</Button>
        </div>
      )}
      {state && !state.available && (
        <p>
          The public page is unavailable: this server needs a production build
          to serve it.
        </p>
      )}
      {state?.available && (
        <>
          <p>
            Anyone with the link can see a read-only copy of your Home, with all
            of your history. It is rebuilt once a day and never shows anything
            else from your archive.
          </p>
          <Checkbox
            role="switch"
            aria-checked={state.enabled}
            checked={state.enabled}
            disabled={change.isPending}
            onChange={(event) => setEnabled(event.target.checked)}
            label="Public page"
          />
          {state.empty && (
            <p className="muted">
              There is nothing to share yet. Import or collect some listening
              history first.
            </p>
          )}
          {state.enabled && link && (
            <>
              <p>
                Link: <code>{link}</code>
              </p>
              <p>
                Last built:{' '}
                {state.built_at
                  ? new Date(state.built_at).toLocaleString()
                  : 'The page is being built.'}
              </p>
              <div className="actions">
                <Button onClick={() => void copy()}>Copy link</Button>
                {confirming ? (
                  <>
                    <Button
                      variant="primary"
                      disabled={change.isPending}
                      onClick={replace}
                    >
                      Replace and cut off the old link
                    </Button>
                    <Button onClick={() => setConfirming(false)}>Cancel</Button>
                  </>
                ) : (
                  <Button
                    disabled={change.isPending}
                    onClick={() => setConfirming(true)}
                  >
                    Replace link
                  </Button>
                )}
              </div>
              {copied === 'done' && <p role="status">Link copied.</p>}
              {copied === 'manual' && (
                <label>
                  <span>Public link</span>
                  <Input
                    readOnly
                    value={link}
                    autoFocus
                    onFocus={(event) => event.currentTarget.select()}
                  />
                </label>
              )}
            </>
          )}
          <p className="muted">
            After you switch the page off or replace the link, a CDN may keep
            showing the old page for up to an hour.
          </p>
        </>
      )}
      {change.error && (
        <p className="error" role="alert">
          {change.error.message}
        </p>
      )}
    </section>
  );
}
