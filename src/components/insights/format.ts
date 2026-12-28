export { decimal } from '../../api';
export const percent = (n: number, total: number) =>
  total ? `${((n / total) * 100).toFixed(1)}%` : 'Unknown';
