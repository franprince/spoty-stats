/** Scope entity details to one local month inside the current selection. */
export function monthQuery(
  query: string,
  month: string,
  period: { from: string | null; to: string | null },
) {
  const params = new URLSearchParams(query);
  const [year, m] = month.split('-').map(Number);
  const first = `${month}-01`;
  const last = `${month}-${String(new Date(Date.UTC(year, m, 0)).getUTCDate()).padStart(2, '0')}`;
  params.set('range', 'custom');
  params.delete('anchor');
  params.set('from', period.from && period.from > first ? period.from : first);
  params.set('to', period.to && period.to < last ? period.to : last);
  return params.toString();
}
