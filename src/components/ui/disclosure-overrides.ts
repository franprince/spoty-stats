/** Formats active disclosure override labels into a count and middle-dot summary. */
export function formatDisclosureOverrides(overrides: readonly string[]): {
  count: number;
  summary: string;
} {
  return {
    count: overrides.length,
    summary: overrides.join(' · '),
  };
}
