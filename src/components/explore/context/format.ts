/** A share with its own denominator guard: nothing recorded is not 0%. */
export const share = (part: number, whole: number) =>
  whole > 0 ? ((part / whole) * 100).toFixed(1) + '%' : 'unknown';
