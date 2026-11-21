import { useState, type FormEvent } from 'react';
import { AudioLines, Fingerprint } from 'lucide-react';
import { api } from '../api';
import type { SessionStatus } from '../shared/auth';
import {
  passkeyBrowserIssue,
  passkeyError,
  signInWithPasskey,
} from '../passkeys';
import { ThemeToggle } from './ThemeToggle';
import { Button, Field, Input, Kicker, Notice } from './ui';

type SignInProps = {
  session?: SessionStatus;
  appearance: Parameters<typeof ThemeToggle>[0];
  onAuthenticated: () => Promise<unknown>;
};

export function SignIn({ session, appearance, onAuthenticated }: SignInProps) {
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);
  async function login(e: FormEvent) {
    e.preventDefault();
    setLoggingIn(true);
    setLoginError('');
    try {
      await api('/api/session', {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
      setPassword('');
      await onAuthenticated();
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : 'Sign-in failed.');
    } finally {
      setLoggingIn(false);
    }
  }
  async function passkeyLogin() {
    setLoggingIn(true);
    setLoginError('');
    try {
      await signInWithPasskey();
      setPassword('');
      await onAuthenticated();
    } catch (error) {
      setLoginError(passkeyError(error));
    } finally {
      setLoggingIn(false);
    }
  }
  return (
    <main className="login">
      <ThemeToggle {...appearance} />
      <span className="login-mark">
        <AudioLines size={28} />
      </span>
      <Kicker as="span">MUSIC STATS</Kicker>
      <h1 className="login-title">
        Your listening,
        <br />
        remembered.
      </h1>
      <p className="login-line">
        A home for every era of you. Sign in to your personal listening archive.
      </p>
      <form className="login-form" onSubmit={(e) => void login(e)}>
        {session?.passkeys?.available && (
          <>
            <Button
              size="large"
              className="passkey-login"
              disabled={loggingIn || !!passkeyBrowserIssue(session.passkeys)}
              onClick={() => void passkeyLogin()}
            >
              <Fingerprint size={20} aria-hidden="true" /> Sign in with a
              passkey
            </Button>
            {passkeyBrowserIssue(session.passkeys) ? (
              <p className="login-line">
                {passkeyBrowserIssue(session.passkeys)}
              </p>
            ) : (
              <span className="login-divider">
                or use your archive password
              </span>
            )}
          </>
        )}
        <Field label="Archive password">
          <Input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            disabled={loggingIn}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <Button
          variant="primary"
          size="large"
          type="submit"
          disabled={loggingIn}
        >
          {loggingIn ? 'Signing in…' : 'Open archive'}
        </Button>
        {loginError && <Notice tone="error">{loginError}</Notice>}
      </form>
    </main>
  );
}
