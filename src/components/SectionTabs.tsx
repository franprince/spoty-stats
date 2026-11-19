import { useContext } from 'react';
import { createPortal } from 'react-dom';
import type { LucideIcon } from 'lucide-react';
import { SectionTabsSlot } from './section-tabs-slot';
import './explore.css';

/** A slim row of text tabs; the current section is underlined. */
export function SectionTabs({
  label,
  sections,
  current,
  onSelect,
}: {
  label: string;
  sections: { id: string; label: string; hint: string; icon: LucideIcon }[];
  current: string;
  onSelect: (id: string) => void;
}) {
  const slot = useContext(SectionTabsSlot);
  const tabs = (
    <nav className="section-tabs" aria-label={label}>
      {sections.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-label={item.label}
          aria-current={current === item.id ? 'page' : undefined}
          title={item.hint}
          onClick={() => onSelect(item.id)}
        >
          {item.label}
        </button>
      ))}
    </nav>
  );
  return slot ? createPortal(tabs, slot) : tabs;
}
