/**
 * A name's length in Latin letters, for its type size down the spine: a
 * Japanese, Chinese or Korean character runs about as long as two.
 */
export const nameLength = (name: string) =>
  [...name].reduce(
    (sum, character) =>
      sum +
      (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(character)
        ? 1.8
        : 1),
    0,
  );
