export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });
  const body = await res.json().catch(() => ({
    error: `Request failed (${res.status}). Files must be smaller than 512 MiB.`,
  }));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status}).`);
  return body as T;
}
export const number = (value: number) => new Intl.NumberFormat().format(value);
export const hours = (ms: number) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(
    ms / 3600000,
  );
