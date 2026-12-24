import { useCallback, useId, useRef } from 'react';
import { ChevronDown, LayoutGrid } from 'lucide-react';
import {
  defaultSection,
  destinationHasMixedFilterScopes,
  isPlainLeftClick,
  locationSearch,
  viewFilterScope,
  type navigation,
} from '../navigation';
import { useControllableOpen, usePopoverDismiss } from './ui';

type DestinationEntry = (typeof navigation)[number];
type SectionEntry = DestinationEntry['sections'][number];

function groupSections(sections: SectionEntry[]) {
  const groups: { label: string; items: SectionEntry[] }[] = [];
  for (const item of sections) {
    const label = item.group ?? '';
    const existing = groups.find((entry) => entry.label === label);
    if (existing) existing.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}

/** Section links stay available through loading, empty and failed queries. */
export function SectionRail({
  destination,
  section,
  hrefForSection,
  onSelect,
  open: controlledOpen,
  onOpenChange,
}: {
  destination: DestinationEntry;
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
    destination.sections.find(
      (item) => item.id === defaultSection[destination.id],
    ) ??
    destination.sections[0];
  const ActiveIcon = active?.icon ?? LayoutGrid;
  const hasGroups = destination.sections.some((item) => Boolean(item.group));
  const groups = hasGroups ? groupSections(destination.sections) : null;
  const showScopeCues = destinationHasMixedFilterScopes(destination);

  const close = useCallback(() => setOpen(false), [setOpen]);
  usePopoverDismiss(open, railRef, toggle, close);

  function collapse(restoreFocus = false) {
    if (!open) return;
    setOpen(false);
    if (restoreFocus) toggle.current?.focus();
  }

  function renderSectionLink(item: SectionEntry) {
    const scope = showScopeCues ? viewFilterScope(item.view) : null;
    const scopeId = scope?.railLabel ? `${id}-scope-${item.id}` : undefined;
    return (
      <a
        className="app-section"
        key={item.id}
        href={
          hrefForSection
            ? hrefForSection(item.id)
            : locationSearch({ tab: destination.id, section: item.id })
        }
        title={item.hint}
        aria-label={scopeId ? item.label : undefined}
        aria-describedby={scopeId}
        aria-current={item.id === section ? 'page' : undefined}
        onClick={(event) => {
          if (!isPlainLeftClick(event)) return;
          event.preventDefault();
          collapse(item.id === section);
          onSelect(item.id);
        }}
      >
        <item.icon size={17} aria-hidden="true" />
        <span className="app-section-label">{item.label}</span>
        {scope?.railLabel && (
          <span className="app-section-scope" id={scopeId}>
            {scope.railLabel}
          </span>
        )}
      </a>
    );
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
        data-grouped={hasGroups ? 'true' : undefined}
      >
        <div className="app-rail-label" aria-hidden="true">
          {destination.label}
        </div>
        {groups
          ? groups.map((group) => (
              <div className="app-rail-group" key={group.label}>
                {group.label && (
                  <div className="app-rail-group-label">{group.label}</div>
                )}
                {group.items.map(renderSectionLink)}
              </div>
            ))
          : destination.sections.map(renderSectionLink)}
      </nav>
    </aside>
  );
}
