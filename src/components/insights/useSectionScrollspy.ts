import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { isPlainLeftClick } from '../../navigation';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    document.documentElement.hasAttribute('data-reduce-motion') ||
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );
}

/**
 * Tracks the currently visible `.insight-section` via IntersectionObserver,
 * handles reduced-motion-aware jump clicks, and keeps the active pill scrolled
 * into view inside horizontally overflowing mobile strips.
 */
export function useSectionScrollspy(sectionIds: readonly string[]) {
  const firstId = sectionIds[0] ?? '';
  const [activeId, setActiveId] = useState(firstId);
  const navRef = useRef<HTMLElement>(null);
  const jumpLockRef = useRef<{ id: string; timer: number } | null>(null);

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      typeof IntersectionObserver === 'undefined' ||
      sectionIds.length === 0
    ) {
      return;
    }

    const elements = sectionIds
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);
    if (elements.length === 0) return;

    const intersecting = new Set<string>();

    const pickActiveFromGeometry = () => {
      const hasLayout = elements.some(
        (el) => el.getBoundingClientRect().height > 0,
      );
      if (!hasLayout) return null;
      let current = sectionIds[0];
      for (const el of elements) {
        if (el.getBoundingClientRect().top <= 120) {
          current = el.id;
        }
      }
      return current;
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).id;
          if (!id) continue;
          if (entry.isIntersecting) {
            intersecting.add(id);
          } else {
            intersecting.delete(id);
          }
        }

        if (jumpLockRef.current) return;

        const nextIntersecting = sectionIds.find((id) => intersecting.has(id));
        if (nextIntersecting) {
          setActiveId(nextIntersecting);
          return;
        }

        const fallback = pickActiveFromGeometry();
        if (fallback) {
          setActiveId(fallback);
        }
      },
      {
        rootMargin: '-80px 0px -65% 0px',
        threshold: 0,
      },
    );

    for (const el of elements) {
      observer.observe(el);
    }

    const clearJumpLock = () => {
      if (!jumpLockRef.current) return;
      window.clearTimeout(jumpLockRef.current.timer);
      jumpLockRef.current = null;
    };

    window.addEventListener('wheel', clearJumpLock, { passive: true });
    window.addEventListener('touchmove', clearJumpLock, { passive: true });
    window.addEventListener('scrollend', clearJumpLock, { passive: true });

    return () => {
      observer.disconnect();
      clearJumpLock();
      window.removeEventListener('wheel', clearJumpLock);
      window.removeEventListener('touchmove', clearJumpLock);
      window.removeEventListener('scrollend', clearJumpLock);
    };
  }, [sectionIds]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav || nav.scrollWidth <= nav.clientWidth) return;
    const activeLink = nav.querySelector<HTMLAnchorElement>(
      `a[href="#${activeId}"]`,
    );
    if (!activeLink) return;
    const navRect = nav.getBoundingClientRect();
    const linkRect = activeLink.getBoundingClientRect();
    const linkLeft = linkRect.left - navRect.left + nav.scrollLeft;
    const linkRight = linkLeft + linkRect.width;
    const viewLeft = nav.scrollLeft;
    const viewRight = viewLeft + nav.clientWidth;
    if (linkLeft < viewLeft || linkRight > viewRight) {
      const targetLeft = Math.max(
        0,
        linkLeft - (nav.clientWidth - linkRect.width) / 2,
      );
      nav.scrollTo?.({
        left: targetLeft,
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
    }
  }, [activeId]);

  const jumpToSection = (id: string, event: MouseEvent<HTMLAnchorElement>) => {
    if (!isPlainLeftClick(event.nativeEvent)) return;
    const target = document.getElementById(id);
    if (!target) return;
    event.preventDefault();
    setActiveId(id);

    const reduced = prefersReducedMotion();
    if (jumpLockRef.current) {
      window.clearTimeout(jumpLockRef.current.timer);
      jumpLockRef.current = null;
    }
    if (!reduced) {
      const timer = window.setTimeout(() => {
        jumpLockRef.current = null;
      }, 1500);
      jumpLockRef.current = { id, timer };
    }

    target.scrollIntoView?.({
      block: 'start',
      behavior: reduced ? 'auto' : 'smooth',
    });
    target.focus?.({ preventScroll: true });

    if (typeof window !== 'undefined' && window.history?.replaceState) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}#${id}`,
      );
    }
  };

  return { activeId, navRef, jumpToSection };
}
