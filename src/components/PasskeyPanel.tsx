import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FingerprintPattern, Trash2 } from 'lucide-react';
import { api, notifySessionLost } from '../api';
import { addPasskey, passkeyBrowserIssue, passkeyError } from '../passkeys';
import type { PasskeyList, SavedPasskey, SessionStatus } from '../shared/auth';
import { Button } from './ui';

export function PasskeyPanel() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['passkeys'],
    queryFn: () => api<PasskeyList>('/api/passkeys'),
    retry: false,
  });
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [removing, setRemoving] = useState<SavedPasskey | null>(null);
  const [pendingAction, setPendingAction] = useState<'add' | 'remove' | null>(
    null,
  );
  const busy = pendingAction !== null;
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const formRef = useRef<HTMLFormElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const removeButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const lastRemovedIdRef = useRef<string | null>(null);
  const restoreFocusRef = useRef(false);
  const issue = passkeyBrowserIssue(query.data?.status);
  const removingId = removing?.id ?? null;

  useEffect(() => {
    if (removingId) {
      formRef.current?.scrollIntoView?.({ block: 'nearest' });
      passwordInputRef.current?.focus();
      return;
    }
    if (restoreFocusRef.current) {
      restoreFocusRef.current = false;
      const id = lastRemovedIdRef.current;
      lastRemovedIdRef.current = null;
      if (id) removeButtonRefs.current.get(id)?.focus();
    }
  }, [removingId]);

  function startRemoval(passkey: SavedPasskey) {
    lastRemovedIdRef.current = passkey.id;
    restoreFocusRef.current = false;
    setRemoving(passkey);
    setPassword('');
    setError('');
    setMessage('');
    if (removing?.id === passkey.id) {
      formRef.current?.scrollIntoView?.({ block: 'nearest' });
      passwordInputRef.current?.focus();
    }
  }

  function cancelRemoval() {
    if (busy) return;
    restoreFocusRef.current = true;
    setRemoving(null);
    setPassword('');
    setError('');
  }
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const confirmation = password;
    const removed = removing;
    setPendingAction(removed ? 'remove' : 'add');
    setError('');
    setMessage('');
    setPassword('');
    try {
      if (removed) {
        await api('/api/passkeys', {
          method: 'DELETE',
          body: JSON.stringify({ id: removed.id, password: confirmation }),
        });
        setRemoving(null);
      } else {
        await addPasskey(name.trim(), confirmation);
        setName('');
        setMessage('Passkey added. You can use it the next time you sign in.');
      }
      const session = await api<SessionStatus>('/api/session');
      if (!session.authenticated) {
        if (removed)
          notifySessionLost(
            { kind: 'passkey-removed', passkeyName: removed.name },
            session,
          );
        // Keep the observed session query so App receives the signed-out state.
        client.removeQueries({
          predicate: (query) => query.queryKey[0] !== 'session',
        });
        client.setQueryData(['session'], session);
      } else {
        if (removed)
          setMessage('Passkey removed. It can no longer open this archive.');
        client.setQueryData(['session'], session);
        await query.refetch();
      }
    } catch (error) {
      setError(passkeyError(error));
    } finally {
      setPendingAction(null);
    }
  }
  return (
    <section
      className="ui-panel archive-wide passkey-panel"
      aria-labelledby="passkey-heading"
    >
      <h2 id="passkey-heading">
        <FingerprintPattern size={22} aria-hidden="true" /> Passkeys
      </h2>
      <p>
        Open your archive with your fingerprint, face, or device PIN. Keep your
        archive password for recovery and managing passkeys.
      </p>
      {query.isPending && <p role="status">Loading passkeys…</p>}
      {query.error && (
        <p className="ui-notice is-error" role="alert">
          {query.error.message}{' '}
          <Button variant="secondary" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </p>
      )}
      {query.data && (
        <>
          {query.data.passkeys?.length === 0 && (
            <p className="ui-muted">No passkeys saved yet.</p>
          )}
          <ul className="passkey-list">
            {query.data.passkeys?.map((passkey) => (
              <li key={passkey.id}>
                <div>
                  <strong>{passkey.name}</strong>
                  <span className="ui-muted">
                    {passkey.rp_id} · Added{' '}
                    {new Date(passkey.created_at).toLocaleDateString()}
                    {passkey.last_used_at
                      ? ` · Last used ${new Date(passkey.last_used_at).toLocaleDateString()}`
                      : ' · Not used yet'}
                  </span>
                </div>
                <Button
                  ref={(node) => {
                    if (node) removeButtonRefs.current.set(passkey.id, node);
                    else removeButtonRefs.current.delete(passkey.id);
                  }}
                  variant="destructive"
                  disabled={busy}
                  aria-label={`Remove ${passkey.name}`}
                  onClick={() => startRemoval(passkey)}
                >
                  <Trash2 size={16} aria-hidden="true" /> Remove
                </Button>
              </li>
            ))}
          </ul>
          {issue && <p className="ui-notice">{issue}</p>}
          {(removing || (query.data.status?.enabled && !issue)) && (
            <form
              ref={formRef}
              className={removing ? 'passkey-form is-removing' : 'passkey-form'}
              onSubmit={(event) => void submit(event)}
              onKeyDown={(event) => {
                if (removing && event.key === 'Escape' && !busy) {
                  event.preventDefault();
                  event.stopPropagation();
                  cancelRemoval();
                }
              }}
            >
              {removing ? (
                <div>
                  <h3>Remove “{removing.name}”?</h3>
                  <p>
                    Sessions opened with this passkey will be signed out. Your
                    archive password will still work.
                  </p>
                </div>
              ) : (
                <label>
                  Passkey name
                  <input
                    value={name}
                    maxLength={80}
                    required
                    placeholder="For example, my phone"
                    autoComplete="off"
                    disabled={busy}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
              )}
              <label>
                Confirm archive password
                <input
                  ref={passwordInputRef}
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  required
                  disabled={busy}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <div className="ui-actions">
                <Button
                  type="submit"
                  variant={
                    removing || pendingAction === 'remove'
                      ? 'destructive'
                      : 'primary'
                  }
                  className={
                    removing || pendingAction === 'remove'
                      ? 'passkey-remove-commit'
                      : undefined
                  }
                  disabled={busy}
                >
                  {pendingAction === 'remove'
                    ? 'Removing passkey…'
                    : pendingAction === 'add'
                      ? 'Waiting…'
                      : removing
                        ? 'Remove passkey'
                        : 'Add passkey'}
                </Button>
                {removing && (
                  <Button
                    variant="secondary"
                    className="passkey-remove-cancel"
                    disabled={busy}
                    onClick={cancelRemoval}
                  >
                    Cancel
                  </Button>
                )}
              </div>
            </form>
          )}
        </>
      )}
      {pendingAction === 'add' && (
        <p role="status">Complete the request on your device…</p>
      )}
      {pendingAction === 'remove' && <p role="status">Removing passkey…</p>}
      {error && (
        <p className="ui-notice is-error" role="alert">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
