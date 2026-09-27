export const percent = (n: number, total: number) =>
  total ? `${((n / total) * 100).toFixed(1)}%` : 'Unknown';
export const decimal = (n: number) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(n);
