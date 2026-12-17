import { createHash, randomBytes } from 'node:crypto';

export const digest = (value: string) =>
  createHash('sha256').update(value).digest();
export const hash = (value: string) => digest(value).toString('hex');
export const random = () => randomBytes(32).toString('base64url');
export const json = (body: unknown, status = 200, cookies: string[] = []) => {
  const headers = new Headers({
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(JSON.stringify(body), { status, headers });
};
export class AuthError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Auth bodies are small even though history uploads can be hundreds of MiB.
export async function input(
  req: Request,
  requireJson = true,
): Promise<Record<string, unknown>> {
  if (
    requireJson &&
    req.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json'
  )
    throw new AuthError('Send an application/json request.', 415);
  const reader = req.body?.getReader();
  if (!reader) throw new AuthError('A request body is required.');
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 65536) {
        await reader.cancel();
        throw new AuthError('Authentication request is too large.', 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new AuthError('Invalid authentication request.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new AuthError('Invalid authentication request.');
  return body as Record<string, unknown>;
}
