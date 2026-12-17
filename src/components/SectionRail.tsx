import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, LayoutGrid } from 'lucide-react';
import type { navigation } from '../navigation';
import { dialogOpen, insideDialog } from './ui';

/** Section links stay available through loading, empty and failed queries. */
export function SectionRail({
  destination,
  section,
  onSelect,
  open: controlledOpen,
  onOpenChange,
}: {
  destination: (typeof navigation)[number];
  section: string;
  onSelect: (id: string) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [controlledOpen, onOpenChange],
  );
  const id = useId();
  const railRef = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const active =
    destination.sections.find((item) => item.id === section) ??
    destination.sections[0];
  const ActiveIcon = active?.icon ?? LayoutGrid;

  useEffect(() => {
    if (!open) return;
    // A modal dialog (artist details opened from the page) sits above the
    // menu: its Escape and taps belong to it, so the menu stays as it was.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (dialogOpen()) return;
      event.preventDefault();
      setOpen(false);
      toggle.current?.focus();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (railRef.current?.contains(target) || insideDialog(target)) return;
      setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open, setOpen]);

  function collapse() {
    if (!open) return;
    setOpen(false);
    toggle.current?.focus();
  }
  return (
    <aside ref={railRef} className="app-rail">
      <button
        ref={toggle}
        className="app-sections-toggle"
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <ActiveIcon size={17} aria-hidden="true" />
        <span className="sr-only">{destination.label} sections:</span>{' '}
        <span className="app-sections-label">
          {active ? active.label : `${destination.label} sections`}
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      <nav
        id={id}
        aria-label={destination.label + ' sections'}
        data-open={open}
      >
        <div className="app-rail-label" aria-hidden>
          {destination.label}
        </div>
        {destination.sections.map((item) => (
          <button
            className="app-section"
            key={item.id}
            type="button"
            title={item.hint}
            aria-current={item.id === section ? 'page' : undefined}
            onClick={() => {
              collapse();
              onSelect(item.id);
            }}
          >
            <item.icon size={17} aria-hidden />
            {item.label}
          </button>
        ))}
      </nav>
    </aside>
  );
}
