import {
  useCallback,
  useRef,
  type CSSProperties,
  type PointerEvent,
} from 'react';
import { usePreferences } from '../../preferences';
import { useReadOnly } from '../../read-only';
import type { StoryMedia } from '../../shared/listening-stories';
import { Frame } from '../home/Frame';
import {
  resolveArtistFrame,
  useArtistFramesContext,
  useArtistFrameValue,
  useStored,
  type ArtistFrame,
  type Finish,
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

function FallbackArtistThumbnail(props: Props) {
  const frame = useArtistFrameValue(props.artistKey);
  return <ArtistArtView {...props} frame={frame} compact />;
}

function ObservedArtistThumbnail({
  frameKey,
  defaultFinish,
  readOnly,
  preferences,
  ...props
}: Props & {
  frameKey: string;
  defaultFinish: Finish | null | undefined;
  readOnly: ReturnType<typeof useReadOnly>;
  preferences: ReturnType<typeof usePreferences>;
}) {
  const own = useStored<ArtistFrame>(frameKey, true);
  const frame = resolveArtistFrame({
    key: frameKey,
    readOnly,
    preferences,
    defaultFinish,
    local: own.data,
  });
  return <ArtistArtView {...props} frame={frame} compact />;
}

export function ArtistThumbnail(props: Props) {
  const shared = useArtistFramesContext();
  const readOnly = useReadOnly();
  const preferences = usePreferences();
  if (!shared) {
    return <FallbackArtistThumbnail {...props} />;
  }
  const key = 'artist:' + props.artistKey;
  const hasOwn =
    !readOnly &&
    !shared.readOnly &&
    Boolean(props.artistKey) &&
    Boolean(shared.keys?.has(key));
  if (hasOwn) {
    return (
      <ObservedArtistThumbnail
        {...props}
        frameKey={key}
        defaultFinish={shared.defaultFinish}
        readOnly={readOnly}
        preferences={preferences}
      />
    );
  }
  const frame = resolveArtistFrame({
    key,
    readOnly,
    preferences,
    defaultFinish: shared.defaultFinish,
    local: undefined,
  });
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
    ratio: number;
    width: number;
    lastX: number;
    lastY: number;
  } | null>(null);
  function move(event: PointerEvent<HTMLSpanElement>) {
    if (!update) return;
    const el = event.currentTarget,
      start = drag.current;
    if (!start || !el.hasPointerCapture(event.pointerId)) return;
    const shift = (pos: number, d: number, r: number) => {
      const overflow = start.width * ((frame.zoom / 100) * Math.max(1, r) - 1);
      return overflow < 1
        ? pos
        : Math.max(0, Math.min(100, Math.round(pos - (d * 100) / overflow)));
    };
    const nextX = shift(start.left, event.clientX - start.x, start.ratio);
    const nextY = shift(start.top, event.clientY - start.y, 1 / start.ratio);
    if (nextX === start.lastX && nextY === start.lastY) return;
    start.lastX = nextX;
    start.lastY = nextY;
    update({ x: nextX, y: nextY });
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
                const el = event.currentTarget;
                el.setPointerCapture(event.pointerId);
                const img = el.querySelector('img');
                if (!img?.naturalWidth || !img.naturalHeight) {
                  drag.current = null;
                  return;
                }
                drag.current = {
                  x: event.clientX,
                  y: event.clientY,
                  left: frame.x,
                  top: frame.y,
                  ratio: img.naturalWidth / img.naturalHeight,
                  width: el.clientWidth,
                  lastX: frame.x,
                  lastY: frame.y,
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
