import type { MouseEvent, ReactNode } from 'react';
import {
  isPlainLeftClick,
  locationSearch,
  type UrlFilters,
} from '../navigation';

// eslint-disable-next-line react-refresh/only-export-components -- shared Explore section href helper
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

export function ExploreSectionLink({
  section,
  className,
  children,
  href,
  hrefForSection,
  filters,
  onOpenSection,
  onOpen,
}: {
  section: string;
  className?: string;
  children: ReactNode;
  href?: string;
  hrefForSection?: (id: string) => string;
  filters?: Partial<UrlFilters>;
  onOpenSection?: (id: string) => void;
  onOpen?: () => void;
}) {
  const resolvedHref =
    href ?? exploreSectionHref(section, filters, hrefForSection);

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if ((!onOpen && !onOpenSection) || !isPlainLeftClick(event.nativeEvent)) {
      return;
    }
    event.preventDefault();
    if (onOpen) {
      onOpen();
    } else {
      onOpenSection?.(section);
    }
  };

  return (
    <a className={className} href={resolvedHref} onClick={handleClick}>
      {children}
    </a>
  );
}
