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
        <LayoutGrid size={17} aria-hidden />
        {destination.label} sections <span>{destination.sections.length}</span>
        <ChevronDown size={16} aria-hidden />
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
