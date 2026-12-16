import { useState, type SubmitEvent } from 'react';
import {
  ArrowRight,
  Eye,
  EyeOff,
  Fingerprint,
  LockKeyhole,
} from 'lucide-react';
import { api } from '../api';
import type { SessionStatus } from '../shared/auth';
import {
  passkeyBrowserIssue,
  passkeyError,
  signInWithPasskey,
} from '../passkeys';
import { ThemeToggle } from './ThemeToggle';
import { ArchivePoster } from './ArchivePoster';
import { Button, Input, Notice } from './ui';

type SignInProps = {
  session?: SessionStatus;
  appearance: Parameters<typeof ThemeToggle>[0];
  onAuthenticated: () => Promise<unknown>;
};

export function SignIn({ session, appearance, onAuthenticated }: SignInProps) {
  const [visible, setVisible] = useState(false);
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);
  async function login(e: SubmitEvent<HTMLFormElement>) {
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
    <ArchivePoster appearance={appearance}>
      <h1 className="login-title">
        Your listening,
        <br />
        <em>remembered.</em>
      </h1>
      <p className="login-line">Sign in to your personal listening archive.</p>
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
        <label htmlFor="archive-password">Archive password</label>
        <div className="login-secret">
          <LockKeyhole size={18} aria-hidden />
          <Input
            id="archive-password"
            placeholder="Enter your password"
            type={visible ? 'text' : 'password'}
            autoComplete="current-password"
            required
            value={password}
            disabled={loggingIn}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            type="button"
            disabled={loggingIn}
            aria-label={visible ? 'Hide password' : 'Show password'}
            onClick={() => setVisible((v) => !v)}
          >
            {visible ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
        <Button
          variant="primary"
          size="large"
          type="submit"
          disabled={loggingIn}
        >
          {loggingIn ? 'Signing in…' : 'Open archive'}{' '}
          <ArrowRight size={18} aria-hidden />
        </Button>
        {loginError && <Notice tone="error">{loginError}</Notice>}
      </form>
    </ArchivePoster>
  );
}
