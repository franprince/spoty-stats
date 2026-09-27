export interface SpotifyOptions {
  clientId?: string;
  redirectUri: string;
  fetch?: typeof fetch;
  intervalMs?: number;
  paused?: () => boolean;
}
export type SpotifyRequest = (
  url: string,
  init: RequestInit,
  beforeAttempt?: () => void,
) => Promise<Response>;
