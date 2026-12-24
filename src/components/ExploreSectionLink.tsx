import type { MouseEvent, ReactNode } from 'react';
import { isPlainLeftClick, type UrlFilters } from '../navigation';
import { exploreSectionHref } from './explore-section-link';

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
