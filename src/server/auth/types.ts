import type { SavedPasskey } from '../../shared/auth';

export interface Options {
  password?: string;
  publicUrl: string;
  clientKey?: (req: Request) => string | undefined;
  trustedProxies?: string[];
}
export interface Credential extends SavedPasskey {
  user_id: string;
  public_key: Uint8Array;
  counter: number;
  transports: string;
  device_type: string;
  backed_up: number;
}
export interface Session {
  expires: number;
  credentialId?: string;
}
export interface Ceremony {
  kind: 'register' | 'authenticate';
  challenge: string;
  origin: string;
  expires: number;
  session?: string;
  name?: string;
  client?: string;
}
