import { createContext } from 'react';

/** Standalone pages draw their tabs inline or in a host slot.
 * The app supplies its own persistent section rail (false). */
export const SectionTabsSlot = createContext<HTMLElement | null | false>(null);
