/**
 * Whether a metadata job's answer is a failure worth an error alert: it gave
 * up after its retries (`failed`) or the provider refused it (`blocked`, such
 * as no Spotify connection or an exhausted quota). A job `queued` for a retry
 * (a provider cooldown) or `unavailable` at the provider is plain status.
 */
export function jobFailed(status: string) {
  return status === 'failed' || status === 'blocked';
}
