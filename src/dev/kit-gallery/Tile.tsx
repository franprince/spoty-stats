import { useId, useRef, type ReactNode } from 'react';
import { MomentReplay } from '../../components/motion/MomentReplay';
import { useMoment } from '../../components/motion/useMoment';

type TileProps = { title: string; moment?: string; children: ReactNode };

/**
 * One example of a part, named by its heading. With `moment`, the tile is its
 * own moment root (`kit-gallery:<moment>`), with a Replay after the heading,
 * so each tile plays on its own.
 */
export function Tile({ title, moment, children }: TileProps) {
  return moment ? (
    <MomentTile title={title} moment={moment}>
      {children}
    </MomentTile>
  ) : (
    <StillTile title={title}>{children}</StillTile>
  );
}

function StillTile({ title, children }: Omit<TileProps, 'moment'>) {
  const id = useId();
  return (
    <article className="kit-gallery-tile" aria-labelledby={id}>
      <h3 id={id}>{title}</h3>
      <div className="kit-gallery-stage">{children}</div>
    </article>
  );
}

function MomentTile({
  title,
  moment: name,
  children,
}: Required<Pick<TileProps, 'moment'>> & Omit<TileProps, 'moment'>) {
  const id = useId();
  const root = useRef<HTMLElement>(null);
  const moment = useMoment(`kit-gallery:${name}`, root);
  return (
    <article
      ref={root}
      className="kit-gallery-tile"
      aria-labelledby={id}
      data-moment={moment.state}
    >
      <h3 id={id}>{title}</h3>
      <MomentReplay moment={moment} />
      <div className="kit-gallery-stage">{children}</div>
    </article>
  );
}
