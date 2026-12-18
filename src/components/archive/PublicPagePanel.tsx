import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { api } from '../../api';
import type { PublicPageState } from '../../shared/public-page';
import { Button, ButtonLink, Checkbox, Input } from '../ui';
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
  const [notice, setNotice] = useState<string | null>(null);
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
  const refresh = useMutation({
    mutationFn: () =>
      api<PublicPageState>('/api/public-page/refresh', { method: 'POST' }),
    onSuccess: (next) => {
      client.setQueryData(queryKey, next);
      setNotice(
        next.built_at
          ? `Public page refreshed. Last built ${new Date(next.built_at).toLocaleString()}.`
          : 'Public page refreshed.',
      );
    },
    // A failed or empty rebuild can still change what the server holds.
    onError: () => void client.invalidateQueries({ queryKey }),
  });
  const busy = change.isPending || refresh.isPending;
  const actionError = refresh.error ?? change.error;
  const link = state?.path ? location.origin + state.path : null;

  function setEnabled(enabled: boolean) {
    setCopied(null);
    setConfirming(false);
    setNotice(null);
    refresh.reset();
    change.mutate(() =>
      api<PublicPageState>('/api/public-page', json({ enabled })),
    );
  }
  function replace() {
    setCopied(null);
    setConfirming(false);
    setNotice(null);
    refresh.reset();
    change.mutate(() =>
      api<PublicPageState>('/api/public-page/link', { method: 'POST' }),
    );
  }
  function refreshNow() {
    if (busy) return;
    setCopied(null);
    setConfirming(false);
    setNotice(null);
    change.reset();
    refresh.mutate();
  }
  async function copy() {
    setNotice(null);
    try {
      await navigator.clipboard.writeText(link!);
      setCopied('done');
    } catch {
      setCopied('manual');
    }
  }

  return (
    <section
      className="ui-panel archive-wide"
      aria-labelledby="public-page-title"
    >
      <h2 id="public-page-title">Public page</h2>
      {/* Always mounted so a refresh is announced without a visible status
          line: success shows as the new Last built time. */}
      <p className="sr-only" role="status" aria-live="polite">
        {notice}
      </p>
      {!state && !query.error && <p role="status">Loading public page…</p>}
      {query.error && !query.isFetching && (
        <div className="query-error ui-notice is-error" role="alert">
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
            of your history. It rebuilds once a day or when you refresh it, and
            never shows anything else from your archive.
          </p>
          <Checkbox
            role="switch"
            aria-checked={state.enabled}
            checked={state.enabled}
            disabled={busy}
            onChange={(event) => setEnabled(event.target.checked)}
            label="Public page"
          />
          {state.empty && (
            <p className="ui-muted">
              There is nothing to share yet. Import or collect some listening
              history first.
            </p>
          )}
          {state.enabled && link && (
            <>
              <p className="archive-public-link-row">
                <span className="ui-muted">Link</span>{' '}
                <a
                  className="archive-public-link"
                  href={link}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <code>{link}</code>
                  <ExternalLink size={14} aria-hidden="true" />
                </a>
              </p>
              <p className="archive-public-built ui-muted">
                Last built:{' '}
                {state.built_at
                  ? new Date(state.built_at).toLocaleString()
                  : 'The page is being built.'}
              </p>
              <div className="ui-actions">
                <ButtonLink
                  variant="primary"
                  href={link}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open public page
                  <ExternalLink size={15} aria-hidden="true" />
                </ButtonLink>
                <Button onClick={() => void copy()}>Copy link</Button>
                <Button
                  disabled={busy}
                  aria-busy={refresh.isPending}
                  onClick={refreshNow}
                >
                  <RefreshCw size={15} aria-hidden="true" />
                  Refresh now
                </Button>
                {confirming ? (
                  <>
                    <Button variant="primary" disabled={busy} onClick={replace}>
                      Replace and cut off the old link
                    </Button>
                    <Button onClick={() => setConfirming(false)}>Cancel</Button>
                  </>
                ) : (
                  <Button disabled={busy} onClick={() => setConfirming(true)}>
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
          <p className="ui-muted">
            After you switch the page off or replace the link, a CDN may keep
            showing the old page for up to an hour.
          </p>
        </>
      )}
      {actionError && (
        <p className="ui-notice is-error" role="alert">
          {actionError.message}
        </p>
      )}
    </section>
  );
}
