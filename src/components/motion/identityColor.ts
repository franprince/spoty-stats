const colors = [
  '#5a9276',
  '#9583bd',
  '#c78360',
  '#598bac',
  '#b08c3e',
  '#b36f91',
  '#548c90',
  '#868a57',
];

/** A persistent identity keeps its color across every story and selected period. */
export function identityColor(key: string): string {
  let hash = 2166136261;
  for (const character of key)
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return colors[(hash >>> 0) % colors.length];
}
