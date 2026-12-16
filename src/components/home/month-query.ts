type Period = { from: string | null; to: string | null };

/**
 * The local days a run of months covers, first to last ('YYYY-MM'), kept
 * inside the current selection's own edges.
 */
export function spanDates(first: string, last: string, period: Period) {
  const [year, m] = last.split('-').map(Number);
  const from = `${first}-01`;
  const to = `${last}-${String(new Date(Date.UTC(year, m, 0)).getUTCDate()).padStart(2, '0')}`;
  return {
    from: period.from && period.from > from ? period.from : from,
    to: period.to && period.to < to ? period.to : to,
  };
}

/** Scope entity details to one local month inside the current selection. */
export function monthQuery(query: string, month: string, period: Period) {
  const params = new URLSearchParams(query);
  const { from, to } = spanDates(month, month, period);
  params.set('range', 'custom');
  params.delete('anchor');
  params.set('from', from);
  params.set('to', to);
  return params.toString();
}
