import { locationSearch, type UrlFilters } from '../navigation';

export function exploreSectionHref(
  section: string,
  filters?: Partial<UrlFilters>,
  hrefForSection?: (id: string) => string,
): string {
  if (hrefForSection) return hrefForSection(section);
  return locationSearch({
    tab: 'explore',
    section,
    filters,
  });
}
