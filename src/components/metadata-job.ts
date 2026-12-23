import type { QueryClient } from '@tanstack/react-query';
import { api } from '../api';
import type { CatalogKind } from '../shared/types';

export type MetadataResolveProvider = 'spotify-api' | 'spotify-oembed';

export type MetadataResolveOptions = {
  kind: CatalogKind;
  id: string;
  provider: MetadataResolveProvider;
  force?: boolean;
  queryClient: Pick<QueryClient, 'invalidateQueries'>;
  doneMessage: string;
  statusPrefix: string;
  fallbackError: string;
  onOutcome?: (outcome: MetadataResolveOutcome) => void;
};

export type MetadataResolveOutcome =
  | { kind: 'done'; message: string }
  | { kind: 'status'; message: string }
  | { kind: 'error'; message: string };

/**
 * Whether a metadata job's answer is a failure worth an error alert: it gave
 * up after its retries (`failed`) or the provider refused it (`blocked`, such
 * as no Spotify connection or an exhausted quota). A job `queued` for a retry
 * (a provider cooldown) or `unavailable` at the provider is plain status.
 */
export function jobFailed(status: string) {
  return status === 'failed' || status === 'blocked';
}

export async function resolveMetadataJob({
  kind,
  id,
  provider,
  force,
  queryClient,
  doneMessage,
  statusPrefix,
  fallbackError,
  onOutcome,
}: MetadataResolveOptions): Promise<MetadataResolveOutcome> {
  const payload =
    typeof force === 'boolean'
      ? { kind, id, provider, force }
      : { kind, id, provider };
  try {
    const result = await api<{
      job: { status: string; error: string | null };
      embed_url?: string | null;
    }>('/api/metadata/resolve', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const outcome: MetadataResolveOutcome =
      result.job.status === 'done'
        ? { kind: 'done', message: doneMessage }
        : jobFailed(result.job.status)
          ? {
              kind: 'error',
              message:
                result.job.error || `${statusPrefix} ${result.job.status}.`,
            }
          : // Queued for a retry (a provider cooldown) or unavailable at the
            // provider is news, not a failure: it reads as plain status.
            {
              kind: 'status',
              message:
                result.job.error || `${statusPrefix} ${result.job.status}.`,
            };
    onOutcome?.(outcome);
    await queryClient.invalidateQueries();
    return outcome;
  } catch (caught) {
    const outcome: MetadataResolveOutcome = {
      kind: 'error',
      message: caught instanceof Error ? caught.message : fallbackError,
    };
    onOutcome?.(outcome);
    return outcome;
  }
}
