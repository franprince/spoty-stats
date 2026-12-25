import {
  useCallback,
  useRef,
  type CSSProperties,
  type PointerEvent,
} from 'react';
import type { StoryMedia } from '../../shared/listening-stories';
import { Frame } from '../home/Frame';
import {
  useArtistFrameValue,
  type ArtistFrame,
  type FrameControl,
} from './frames';
import './art.css';

type Props = {
  artistKey: string;
  name: string;
  alt?: string;
  media?: StoryMedia;
  image?: string | null;
  className?: string;
  width?: string;
};
export function ArtistThumbnail(props: Props) {
  const frame = useArtistFrameValue(props.artistKey);
  return <ArtistArtView {...props} frame={frame} compact />;
}

export function ArtistArt({
  control,
  ...props
}: Props & { control: FrameControl; compact?: boolean }) {
  return (
    <ArtistArtView
      {...props}
      frame={control.frame}
      editing={control.editing}
      update={control.update}
    />
  );
}

function ArtistArtView({
  frame,
  editing = false,
  update,
  artistKey,
  name,
  alt,
  media,
  image,
  className = '',
  width,
  compact = false,
}: Props & {
  frame: ArtistFrame;
  editing?: boolean;
  update?: FrameControl['update'];
  compact?: boolean;
}) {
  const photo = frame.source === 'Photo' ? frame.photo : undefined;
  const attach = useCallback(
    (node: HTMLImageElement | null) => {
      if (!node || !photo) return;
      const url = URL.createObjectURL(photo);
      node.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [photo],
  );
  const fill = frame.source === 'Photo' && frame.fill;
  const drag = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  function move(event: PointerEvent<HTMLSpanElement>) {
    if (!update) return;
    const el = event.currentTarget,
      start = drag.current;
    if (!start || !el.hasPointerCapture(event.pointerId)) return;
    const img = el.querySelector('img');
    if (!img?.naturalWidth) return;
    const ratio = img.naturalWidth / img.naturalHeight;
    const shift = (pos: number, d: number, r: number) => {
      const overflow =
        el.clientWidth * ((frame.zoom / 100) * Math.max(1, r) - 1);
      return overflow < 1
        ? pos
        : Math.max(0, Math.min(100, Math.round(pos - (d * 100) / overflow)));
    };
    update({
      x: shift(start.left, event.clientX - start.x, ratio),
      y: shift(start.top, event.clientY - start.y, 1 / ratio),
    });
  }
  const style = {
    '--art-mat': 'var(--mat-' + frame.mat.toLowerCase().replace(' ', '-') + ')',
    '--art-size': frame.size / 32,
    '--art-inset': (frame.style === 'Bare' ? 0 : frame.pad) + '%',
    '--art-zoom': fill ? frame.zoom / 100 : 1,
    '--art-x': frame.x + '%',
    '--art-y': frame.y + '%',
  } as CSSProperties;
  return (
    <span
      className={'artist-art ' + className}
      data-finish={frame.style}
      data-compact={compact || undefined}
      style={style}
    >
      <span
        className="artist-window"
        data-fill={fill || undefined}
        {...(editing && !compact && fill && update
          ? {
              'data-draggable': '',
              onPointerDown: (event: PointerEvent<HTMLSpanElement>) => {
                event.preventDefault();
                event.currentTarget.setPointerCapture(event.pointerId);
                drag.current = {
                  x: event.clientX,
                  y: event.clientY,
                  left: frame.x,
                  top: frame.y,
                };
              },
              onPointerMove: move,
              onLostPointerCapture: () => {
                drag.current = null;
              },
            }
          : {})}
      >
        {photo ? (
          <span className="frame">
            <img
              ref={attach}
              alt={alt === '' ? '' : name + ' · local photo'}
              decoding="async"
              loading={compact ? 'lazy' : 'eager'}
            />
          </span>
        ) : (
          <Frame
            media={media}
            alt={alt ?? (!media ? name + ' artist image' : undefined)}
            initialsOnly={frame.source === 'Initials'}
            image={frame.source === 'Catalog' ? image : null}
            name={name}
            identity={artistKey}
            width={width}
            eager={
              compact ? undefined : { sizes: '(max-width: 750px) 64vw, 420px' }
            }
          />
        )}
      </span>
    </span>
  );
}
