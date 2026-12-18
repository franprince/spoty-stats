/** The only raw export values any Listening context view may read. */
export const contextFields = [
  'platform',
  'shuffle',
  'offline',
  'reason_start',
  'reason_end',
  'country',
] as const;

export type ContextFieldName = (typeof contextFields)[number];

export type ContextLabels = [string, string, string, string, string, string];

export const fieldAt = (name: ContextFieldName) => contextFields.indexOf(name);

function normalizeContextValue(item: unknown): string {
  return typeof item === 'boolean'
    ? item
      ? 'Yes'
      : 'No'
    : typeof item === 'string'
      ? item.trim().slice(0, 80)
      : '';
}

/** Extract the six allowlisted context labels directly from a parsed record object. */
export function allowedLabelsFromObject(
  value: Record<string, unknown>,
): ContextLabels {
  return [
    normalizeContextValue(value.platform),
    normalizeContextValue(value.shuffle),
    normalizeContextValue(value.offline),
    normalizeContextValue(value.reason_start),
    normalizeContextValue(value.reason_end),
    normalizeContextValue(value.conn_country),
  ];
}

/** One short label per allowlisted field; '' means the row did not supply it. */
export function allowedLabels(raw: string): string[] {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  return allowedLabelsFromObject(value as Record<string, unknown>);
}
