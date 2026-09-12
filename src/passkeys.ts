import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { api } from './api';
import type { PasskeyStatus } from './shared/auth';

export function passkeyBrowserIssue(status?: PasskeyStatus): string | null {
  if (status?.reason) return status.reason;
  if (status?.rp_id === 'localhost' && window.location.hostname !== 'localhost')
    return 'Open this archive at localhost instead of its IP address to use passkeys.';
  if (!window.isSecureContext)
    return 'Open this archive over HTTPS (or localhost) to use passkeys.';
  if (!browserSupportsWebAuthn())
    return 'This browser does not support passkeys. You can still use your archive password.';
  return null;
}

export function passkeyError(error: unknown): string {
  if (error instanceof Error || error instanceof DOMException) {
    const code = String('code' in error ? error.code : '');
    if (
      ['NotAllowedError', 'AbortError'].includes(error.name) ||
      code === 'ERROR_CEREMONY_ABORTED'
    )
      return 'Passkey request was cancelled or timed out. Try again or use your archive password.';
    if (
      error.name === 'InvalidStateError' ||
      code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED'
    )
      return 'This passkey is already registered. Choose a different device or password manager.';
    return error.message;
  }
  return 'Passkey request failed. Try again or use your archive password.';
}

export async function signInWithPasskey() {
  const optionsJSON = await api<PublicKeyCredentialRequestOptionsJSON>(
    '/api/passkeys/authenticate/options',
    { method: 'POST' },
  );
  const response = await startAuthentication({ optionsJSON });
  await api('/api/passkeys/authenticate/verify', {
    method: 'POST',
    body: JSON.stringify({ response }),
  });
}

export async function addPasskey(name: string, password: string) {
  const optionsJSON = await api<PublicKeyCredentialCreationOptionsJSON>(
    '/api/passkeys/register/options',
    {
      method: 'POST',
      body: JSON.stringify({ name, password }),
    },
  );
  const response = await startRegistration({ optionsJSON });
  await api('/api/passkeys/register/verify', {
    method: 'POST',
    body: JSON.stringify({ response }),
  });
}
