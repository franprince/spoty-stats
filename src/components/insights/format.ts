export const percent = (n: number, total: number) =>
  total ? `${((n / total) * 100).toFixed(1)}%` : 'Unknown';
const decimalFormat = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 1,
});
export const decimal = (n: number) => decimalFormat.format(n);
