export const CARD_PALETTES = {
  Lavender: '#d4bdff',
  Lime: '#d8f577',
  Peach: '#ffbd97',
  'Sky blue': '#a9dce9',
} as const;

export type CardPalette = keyof typeof CARD_PALETTES;
