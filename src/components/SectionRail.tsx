import { useId, useRef, useState } from 'react';
import { ChevronDown, LayoutGrid } from 'lucide-react';
import type { navigation } from '../navigation';

/** Section links stay available through loading, empty and failed queries. */
export function SectionRail({
  destination,
  section,
  onSelect,
}: {
  destination: (typeof navigation)[number];
  section: string;
  onSelect: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const active =
    destination.sections.find((item) => item.id === section) ??
    destination.sections[0];
  const ActiveIcon = active?.icon ?? LayoutGrid;
  function collapse() {
    setOpen(false);
    if (open) toggle.current?.focus();
  }
  return (
    <aside
      className="app-rail"
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') collapse();
      }}
    >
      <button
        ref={toggle}
        className="app-sections-toggle"
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <ActiveIcon size={16} aria-hidden="true" />
        <span className="sr-only">{destination.label} sections:</span>{' '}
        <span className="app-sections-label">
          {active ? active.label : `${destination.label} sections`}
        </span>
        <ChevronDown size={14} aria-hidden="true" />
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
