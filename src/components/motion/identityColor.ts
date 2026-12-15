const colors = [
  '#748536',
  '#765b9e',
  '#a75f43',
  '#3e7b91',
  '#824930',
  '#5e467f',
  '#305b6d',
  '#59672a',
];

/** A persistent identity keeps its color across every story and selected period. */
export function identityIndex(key: string) {
  let hash = 2166136261;
  for (const character of key)
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return (hash >>> 0) % colors.length;
}

export function identityColor(key: string): string {
  const index = identityIndex(key);
  return `var(--identity-${index + 1}, ${colors[index]})`;
}
