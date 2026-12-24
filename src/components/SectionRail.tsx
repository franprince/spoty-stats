import { useCallback, useId, useRef } from 'react';
import { ChevronDown, LayoutGrid } from 'lucide-react';
import {
  isPlainLeftClick,
  locationSearch,
  type navigation,
} from '../navigation';
import { useControllableOpen, usePopoverDismiss } from './ui';

/** Section links stay available through loading, empty and failed queries. */
export function SectionRail({
  destination,
  section,
  hrefForSection,
  onSelect,
  open: controlledOpen,
  onOpenChange,
}: {
  destination: (typeof navigation)[number];
  section: string;
  hrefForSection?: (id: string) => string;
  onSelect: (id: string) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useControllableOpen(controlledOpen, onOpenChange);
  const id = useId();
  const railRef = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const active =
    destination.sections.find((item) => item.id === section) ??
    destination.sections[0];
  const ActiveIcon = active?.icon ?? LayoutGrid;

  const close = useCallback(() => setOpen(false), [setOpen]);
  usePopoverDismiss(open, railRef, toggle, close);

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
          <a
            className="app-section"
            key={item.id}
            href={
              hrefForSection
                ? hrefForSection(item.id)
                : locationSearch({ tab: destination.id, section: item.id })
            }
            title={item.hint}
            aria-current={item.id === section ? 'page' : undefined}
            onClick={(event) => {
              if (!isPlainLeftClick(event)) return;
              event.preventDefault();
              collapse();
              onSelect(item.id);
            }}
          >
            <item.icon size={17} aria-hidden />
            {item.label}
          </a>
        ))}
      </nav>
    </aside>
  );
}
