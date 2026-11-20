/** A life chapter as its form holds it. */
export type ChapterDraft = {
  /** Empty for a new chapter. */
  id: string;
  title: string;
  note: string;
  from_day: string;
  to_day: string;
};
export const NEW_CHAPTER: ChapterDraft = {
  id: '',
  title: '',
  note: '',
  from_day: '',
  to_day: '',
};
