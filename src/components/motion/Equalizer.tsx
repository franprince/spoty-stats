import type { CSSProperties } from 'react';
import {
  barShapes,
  EQUALIZER_BARS,
  litBars,
  sizedHeights,
} from './equalizer-bars';
import { useInView } from './useInView';
import './equalizer.css';

/**
 * Equalizer bars that dance while in view. Given a share, the first bars
 * light up to it and end on a bright head bar; given values, every bar is lit
 * and sized by its value. Decorative: the caller says the same in words.
 */
export function Equalizer(
  props: ({ share: number; bars?: number } | { values: readonly number[] }) & {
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
  const lit = sized ? count : litBars(props.share, count);
  const head = sized ? -1 : lit - 1;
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
