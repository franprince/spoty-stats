import { createContext } from 'react';

/**
 * Where section tabs are drawn. The app shell offers a row under its top bar;
 * without one (a section rendered on its own) the tabs stay where they are.
 */
export const SectionTabsSlot = createContext<HTMLElement | null>(null);
