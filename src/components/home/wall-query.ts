/** The deck's query with only `range` set to `all`; order and other values kept. */
export function wallQuery(query: string): string {
  const params = new URLSearchParams(query);
  params.set('range', 'all');
  return params.toString();
}
