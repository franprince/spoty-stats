import { useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, number } from '../api';
import { Button, Field, InlineError, Input } from './ui';

interface Status {
  enabled: boolean;
  connected: boolean;
  running: boolean;
  pause_reason: string | null;
  cooldown_until: number;
  budget: { used: number; limit: number };
  jobs: { status: string; count: number }[];
  recent: {
    job_key: string;
    kind: string;
    entity_id: string;
    display_name?: string | null;
    status: string;
    error: string | null;
    next_attempt: number;
  }[];
  coverage: {
    tracks: number;
    events: number;
    tracks_with_artwork: number | null;
    events_with_artwork: number | null;
  };
}
function parseDailyLimit(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 500
    ? parsed
    : null;
}

function shouldPollMetadataStatus(data?: Status): boolean {
  if (!data) return false;
  if (data.running) return true;
  if (!data.enabled || !data.connected || data.pause_reason) return false;
  return Boolean(
    data.jobs?.some(
      (job) =>
        (job.status === 'queued' || job.status === 'running') && job.count > 0,
    ),
  );
}

export function MetadataPanel({ refreshMs = 15000 }: { refreshMs?: number }) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [actionError, setActionError] = useState(''),
    [lastFailedAction, setLastFailedAction] = useState<{
      path: string;
      body: unknown;
    } | null>(null),
    [limit, setLimit] = useState<string | null>(null);
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['metadata-status'],
    queryFn: () => api<Status>('/api/metadata'),
    refetchInterval: (query) =>
      shouldPollMetadataStatus(query.state.data) ? refreshMs : false,
  });
  const limitHintId = useId();
  const limitErrorId = useId();
  const limitValue = limit ?? String(data?.budget?.limit ?? 50);
  const parsedLimit = parseDailyLimit(limitValue);
  const limitInvalid = parsedLimit === null;
  async function action(path: string, body: unknown) {
    setBusy(true);
    setMessage('');
    setActionError('');
    setLastFailedAction(null);
    try {
      const result = await api<{ selected?: number }>(path, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setMessage(
        result.selected !== undefined
          ? `${number(result.selected)} tracks selected. Completion runs while enabled and connected.`
          : 'Metadata settings saved.',
      );
      await client.invalidateQueries({ queryKey: ['metadata-status'] });
      if (
        path === '/api/metadata/settings' &&
        typeof body === 'object' &&
        body !== null &&
        'daily_limit' in body
      ) {
        setLimit(null);
      }
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : 'Metadata action failed.',
      );
      setLastFailedAction({ path, body });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="ui-panel">
      <h2>Complete missing metadata</h2>
      <p>
        Start with your most-played tracks missing artwork or catalog details.
        This job uses your connected Spotify account; your listening statistics
        do not depend on its progress.
      </p>
      {error && (
        <InlineError
          title={
            data
              ? "Couldn't update metadata status. Showing previous coverage counts."
              : "Couldn't load metadata status"
          }
          message={error.message}
          onRetry={() => void refetch()}
          retryDisabled={isFetching}
        />
      )}
      {data && (
        <>
          <div className="coverage-grid">
            <div>
              <strong>
                {number(data.coverage?.tracks_with_artwork || 0)} /{' '}
                {number(data.coverage?.tracks || 0)}
              </strong>
              <span>Spotify track IDs with a saved artwork URL</span>
            </div>
            <div>
              <strong>
                {number(data.coverage?.events_with_artwork || 0)} /{' '}
                {number(data.coverage?.events || 0)}
              </strong>
              <span>Recorded events covered by those URLs</span>
            </div>
          </div>
          <p>
            {data.enabled
              ? 'Background completion enabled'
              : 'Background completion paused'}{' '}
            · {data.budget?.used || 0} / {data.budget?.limit || 50} catalog
            requests today (UTC)
          </p>
          {data.pause_reason && (
            <p className="ui-notice">{data.pause_reason}</p>
          )}
          {data.cooldown_until > Date.now() && (
            <p>
              Spotify cooldown until{' '}
              {new Date(data.cooldown_until).toLocaleString()}.
            </p>
          )}
          <div className="ui-actions">
            <Button
              variant="primary"
              disabled={busy || !data.connected}
              onClick={() =>
                void action('/api/metadata/backlog', { limit: 100 })
              }
            >
              Queue next 100 tracks
            </Button>
            <Button
              variant="secondary"
              disabled={busy || (!data.enabled && !data.connected)}
              onClick={() =>
                void action('/api/metadata/settings', {
                  enabled: !data.enabled,
                })
              }
            >
              {data.enabled ? 'Pause completion' : 'Resume completion'}
            </Button>
          </div>
          <Field
            label="Daily catalog request limit"
            className="metadata-budget"
          >
            <Input
              type="number"
              min="1"
              max="500"
              value={limitValue}
              aria-invalid={limitInvalid || undefined}
              aria-describedby={
                limitInvalid ? `${limitHintId} ${limitErrorId}` : limitHintId
              }
              onChange={(e) => setLimit(e.target.value)}
            />
          </Field>
          <p id={limitHintId} className="ui-muted metadata-budget-hint">
            Whole numbers from 1 to 500.
          </p>
          {limitInvalid && (
            <p
              id={limitErrorId}
              role="alert"
              className="ui-notice is-error metadata-budget-error"
            >
              Enter a whole number from 1 to 500.
            </p>
          )}
          <Button
            variant="secondary"
            disabled={busy || limitInvalid}
            onClick={() => {
              if (parsedLimit === null) return;
              void action('/api/metadata/settings', {
                enabled: data.enabled,
                daily_limit: parsedLimit,
              });
            }}
          >
            Save request limit
          </Button>
          <p className="ui-muted">
            This is your application budget, not Spotify’s quota. Retries and
            related artist requests count too. Quota exhaustion pauses requests
            until you explicitly resume after the cooldown. Browsing a ranking
            does not start a batch.
          </p>
          {!!data.jobs?.length && (
            <p>
              {data.jobs
                .map((j) => `${number(j.count)} ${j.status}`)
                .join(' · ')}
            </p>
          )}
          <details>
            <summary>Recent metadata jobs</summary>
            {data.recent?.length ? (
              <ul className="ui-results">
                {data.recent.map((j) => (
                  <li key={j.job_key}>
                    <a
                      href={`https://open.spotify.com/${j.kind}/${j.entity_id}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {j.display_name || `${j.kind} ${j.entity_id}`}
                    </a>{' '}
                    · {j.status}
                    {j.error ? ' · ' + j.error : ''}
                    {j.status === 'queued' && j.next_attempt > Date.now()
                      ? ' · eligible ' +
                        new Date(j.next_attempt).toLocaleString()
                      : ''}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ui-muted">No recent metadata jobs yet.</p>
            )}
          </details>
        </>
      )}
      {!data && !error && <p role="status">Loading completion status…</p>}
      {actionError && (
        <InlineError
          title="Metadata action failed"
          message={actionError}
          onRetry={
            lastFailedAction
              ? () => void action(lastFailedAction.path, lastFailedAction.body)
              : undefined
          }
          retryDisabled={busy}
        />
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
