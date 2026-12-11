import { useContext } from 'react';
import { createPortal } from 'react-dom';
import type { LucideIcon } from 'lucide-react';
import { SectionTabsSlot } from './section-tabs-slot';
import { Tabs } from './ui';

/** A destination's sections, as the shared tab row, drawn in the app bar. */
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
  if (slot === false) return null;
  const tabs = (
    <Tabs
      label={label}
      items={sections}
      current={current}
      onSelect={onSelect}
    />
  );
  return slot ? createPortal(tabs, slot) : tabs;
}
