import { createHash } from 'node:crypto';

export type Row = Record<string, unknown>;
export const object = (value: unknown): value is Row =>
  !!value && typeof value === 'object' && !Array.isArray(value);
export const str = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 ? value : null;
export const normalize = (value: string) =>
  value.normalize('NFC').trim().toLocaleLowerCase('en-US');
export const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');
export function stable(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (object(value))
    return (
      '{' +
      Object.keys(value)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + stable(value[k]))
        .join(',') +
      '}'
    );
  return JSON.stringify(value);
}
