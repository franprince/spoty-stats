import type { ComponentType } from 'react';

/**
 * A life chapter as Home shows it: title and days only. The private note is
 * dropped when the response is read, so no Home component can render it.
 */
export interface HomeChapter {
  id: string;
  title: string;
  from_day: string;
  to_day: string;
  /** 1 for the earliest chapter; the text shown on a marker. */
  number: number;
}
export interface NamesData {
  chapters: HomeChapter[];
  /** Era name by local month (YYYY-MM). */
  eras: Record<string, string>;
  /** What could not be loaded, in plain words. */
  problems: string[];
}
/**
 * Life chapters and era names, with the pieces that draw them. All of it
 * arrives from a separate chunk after the timeline, so Home's own code only
 * knows this shape.
 */
export interface TimelineNames extends NamesData {
  /** Spoken suffix for a month's bar, empty when no chapter covers it. */
  label: (month: string) => string;
  /** The chapters reaching the timeline's months, by year; null if none. */
  Chapters: ComponentType<{ names: NamesData; months: string[] }>;
  Detail: ComponentType<{
    names: NamesData;
    month: string;
    onOpenChapters?: () => void;
  }>;
}
export type NamesLoader = ComponentType<{
  onChange: (names: TimelineNames) => void;
}>;
