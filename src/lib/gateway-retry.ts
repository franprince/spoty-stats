import { ApiError } from '../api';

const GATEWAY_STATUSES = [502, 503, 504];

/**
 * Heavy analytics can outlast a proxy's timeout, so a gateway error is retried
 * a few times while client errors fail at once.
 */
export function retryGateway(failures: number, error: Error) {
  if (error instanceof ApiError) {
    if (GATEWAY_STATUSES.includes(error.status)) return failures < 5;
    if (error.status >= 400 && error.status < 500) return false;
  }
  return failures < 1;
}

export const GATEWAY_RETRY_DELAY = 5000;

/** True while a query is retrying after a gateway error. */
export function recoveringFromGateway(query: {
  isFetching: boolean;
  failureReason: Error | null;
}) {
  return (
    query.isFetching &&
    query.failureReason instanceof ApiError &&
    GATEWAY_STATUSES.includes(query.failureReason.status)
  );
}
