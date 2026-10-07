import { ArrowUpRight, type LucideIcon } from 'lucide-react';
import './explore.css';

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
  return (
    <nav className="explore-tabs section-tabs" aria-label={label}>
      {sections.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-label={item.label}
          aria-current={current === item.id ? 'page' : undefined}
          className={current === item.id ? 'selected' : ''}
          onClick={() => onSelect(item.id)}
        >
          <span className="explore-tab-icon">
            <item.icon size={19} aria-hidden="true" />
          </span>
          <span className="explore-tab-copy">
            <strong>{item.label}</strong>
            <small>{item.hint}</small>
          </span>
          <ArrowUpRight
            size={15}
            className="explore-tab-arrow"
            aria-hidden="true"
          />
        </button>
      ))}
    </nav>
  );
}
