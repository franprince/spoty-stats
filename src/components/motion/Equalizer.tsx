import type { CSSProperties } from 'react';
import {
  barShapes,
  EQUALIZER_BARS,
  litBars,
  litValues,
  sizedHeights,
} from './equalizer-bars';
import { useInView } from './useInView';
import './equalizer.css';

/**
 * Equalizer bars that dance while in view. Given a share, the first bars
 * light up to it and end on a bright head bar. Given values, every bar is
 * sized by its value and lit; with `lit`, only the first `lit` bars are
 * (rounded, 0 to the count), ending on the head bar, and the rest stay
 * unlit, as in share mode. Decorative: the caller says the same in words.
 */
export function Equalizer(
  props: (
    | { share: number; bars?: number }
    | {
        values: readonly number[];
        /** Light only the first bars, the last of them the head. */
        lit?: number;
      }
  ) & {
    /** Dance faster, as when a goal is close. */
    fast?: boolean;
    className?: string;
  },
) {
  const { fast = false, className = '' } = props;
  const ref = useInView<HTMLSpanElement>();
  const sized = 'values' in props;
  const count = sized ? props.values.length : (props.bars ?? EQUALIZER_BARS);
  const shapes = barShapes(count);
  const heights = sized
    ? sizedHeights(props.values)
    : shapes.map((shape) => shape.height);
  // Values light every bar, with no head, unless `lit` says how many.
  const every = 'values' in props && props.lit === undefined;
  const lit =
    'share' in props
      ? litBars(props.share, count)
      : props.lit === undefined
        ? count
        : litValues(props.lit, count);
  const head = every ? -1 : lit - 1;
  return (
    <span
      ref={ref}
      className={['kit-eq', fast && 'is-fast', className]
        .filter(Boolean)
        .join(' ')}
      aria-hidden="true"
    >
      {shapes.map((shape, i) => (
        <span
          key={i}
          className={i === head ? 'is-lit is-head' : i < lit ? 'is-lit' : ''}
          style={{ '--h': heights[i], '--tempo': shape.tempo } as CSSProperties}
        />
      ))}
    </span>
  );
}
