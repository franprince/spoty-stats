import { hours, number } from '../../api';

export const date = (value: string | null) => value?.slice(0, 10) ?? '';
export const yearOf = (value: string | null) =>
  Number(date(value).slice(0, 4)) || new Date().getFullYear();
export const sentence = (
  count: number,
  singular: string,
  plural = singular + 's',
) => `${number(count)} ${count === 1 ? singular : plural}`;
export const measured = (ms: number) =>
  ms > 0 && ms < 360000
    ? `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(ms / 60000)} measured min`
    : `${hours(ms)} measured hours`;
