import type { CSSProperties } from 'react';
import { Frame } from '../../components/home/Frame';

/**
 * A picture with no network: a `Frame` with no media, so it shows the name's
 * initials on its identity colour. `size` is its width; it is square. Inside
 * a slot that sizes its child (a record's label, a sleeve), the slot wins.
 */
export function Picture({
  name,
  size = '120px',
}: {
  name: string;
  size?: string;
}) {
  return (
    <span
      className="kit-gallery-picture"
      style={{ '--picture-size': size } as CSSProperties}
    >
      <Frame name={name} image={null} width={size} />
    </span>
  );
}
