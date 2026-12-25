import {
  useState,
  useEffect,
  useEffectEvent,
  useRef,
  type ChangeEvent,
} from 'react';
import { Check, ImagePlus } from 'lucide-react';
import { Button, Checkbox, Notice, useFocusOnTransition } from '../ui';
import { useMotionPreference } from '../motion/motion-preference';
import { center, mats, styles, type FrameControl } from './frames';
import './frame-editor.css';

export function FrameEditor({
  control,
  name,
}: {
  control: FrameControl;
  name: string;
}) {
  const { frame, update } = control;
  const { reducedMotion } = useMotionPreference();
  const editor = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const focusEditor = useEffectEvent(() => {
    heading.current?.focus({ preventScroll: true });
    const panel = editor.current;
    const target = panel?.closest<HTMLElement>('[data-framing]') ?? panel;
    const box = target?.getBoundingClientRect();
    if (!target || !box) return;
    const dialog = target.closest<HTMLElement>('dialog');
    const containerBox = dialog?.getBoundingClientRect();
    const headerHeight =
      dialog
        ?.querySelector<HTMLElement>('.ui-dialog-header')
        ?.getBoundingClientRect().height ?? 0;
    const topBound = (containerBox?.top ?? 0) + headerHeight;
    const bottomBound = containerBox?.bottom ?? window.innerHeight;
    const viewportHeight = Math.max(0, bottomBound - topBound);
    const height = box.height || Math.max(0, box.bottom - box.top);
    const fitsViewport = height <= viewportHeight;
    const clipped =
      box.top < topBound ||
      (box.bottom > bottomBound && (fitsViewport || box.top >= bottomBound));
    if (clipped) {
      target.scrollIntoView?.({
        block: !fitsViewport ? 'start' : 'nearest',
        behavior: reducedMotion ? 'auto' : 'smooth',
      });
    }
  });
  useEffect(() => {
    focusEditor();
  }, []);
  useFocusOnTransition(control.pendingReset, cancelButton);
  const [pending, setPending] = useState<'idle' | 'saving' | 'loading'>('idle');
  const busy = pending !== 'idle';
  const [error, setError] = useState('');
  const [makeDefault, setDefault] = useState(false);
  const primaryLabel =
    pending === 'saving'
      ? control.pendingReset
        ? 'Resetting...'
        : 'Saving...'
      : control.pendingReset
        ? 'Confirm reset'
        : 'Done';
  const statusMessage =
    pending === 'saving'
      ? control.pendingReset
        ? 'Resetting artwork frame...'
        : 'Saving artwork frame...'
      : pending === 'loading'
        ? 'Opening photo...'
        : control.pendingReset
          ? `Reset staged for ${name}. Choose Confirm reset to remove custom frame and photo, or Cancel to keep them.`
          : '';
  async function save() {
    setPending('saving');
    setError('');
    try {
      await control.save(makeDefault);
    } catch {
      setError(
        'Could not save this frame. Check your connection and browser storage, then try again.',
      );
    } finally {
      setPending('idle');
    }
  }
  async function load(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Choose a PNG, JPEG or WebP image.');
      return;
    }
    setPending('loading');
    setError('');
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      update({
        photo: file.slice(0, file.size, file.type),
        source: 'Photo',
        ...center,
      });
    } catch {
      setError('This image could not be opened.');
    } finally {
      URL.revokeObjectURL(url);
      setPending('idle');
    }
  }
  function slider(
    key: 'size' | 'pad' | 'zoom' | 'x' | 'y',
    label: string,
    min: number,
    max: number,
    disabled = false,
  ) {
    return (
      <label className="artist-adjust">
        <span>
          {label} <span>{frame[key]}%</span>
        </span>
        <input
          type="range"
          min={min}
          max={max}
          value={frame[key]}
          disabled={disabled}
          onChange={(e) => update({ [key]: Number(e.target.value) })}
        />
      </label>
    );
  }
  return (
    <section ref={editor} className="artist-editor" aria-label="Artwork frame">
      <div className="artist-tools">
        <div className="artist-heading">
          <p className="artist-eyebrow">{name}</p>
          <h3 ref={heading} tabIndex={-1}>
            Artwork frame
          </h3>
        </div>
        <div className="artist-actions">
          <Button
            ref={cancelButton}
            variant="quiet"
            size="compact"
            disabled={busy}
            onClick={control.cancel}
          >
            Cancel
          </Button>
          <Button
            variant="quiet"
            size="compact"
            disabled={busy || control.pendingReset}
            onClick={() => {
              control.reset();
              setDefault(false);
              setError('');
            }}
          >
            Reset
          </Button>
          <Button
            variant="primary"
            size="compact"
            disabled={busy}
            aria-busy={pending === 'saving'}
            onClick={() => void save()}
          >
            <Check size={16} aria-hidden />
            {primaryLabel}
          </Button>
        </div>
      </div>
      {statusMessage && (
        <p className="artist-status" role="status" aria-live="polite">
          {statusMessage}
        </p>
      )}
      <fieldset disabled={busy} className="artist-options-grid">
        <div>
          <div className="artist-label">
            Image
            <label className="artist-upload">
              <ImagePlus size={15} aria-hidden />
              {pending === 'loading' ? 'Opening photo...' : 'Choose photo'}
              <input
                type="file"
                accept="image/png,image/webp,image/jpeg"
                onChange={load}
              />
            </label>
          </div>
          <div className="artist-segment">
            {(['Catalog', 'Initials', 'Photo'] as const).map((source) => (
              <button
                type="button"
                key={source}
                disabled={source === 'Photo' && !frame.photo}
                aria-pressed={frame.source === source}
                onClick={() => update({ source })}
              >
                {source}
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="artist-label">Frame</div>
          <div className="artist-segment">
            {styles.map((style) => (
              <button
                type="button"
                key={style}
                aria-pressed={frame.style === style}
                onClick={() => update({ style })}
              >
                {style}
              </button>
            ))}
          </div>
        </div>
        {slider('size', 'Artwork size', 20, 32)}
        {slider('pad', 'Mat width', 0, 15, frame.style === 'Bare')}
        <div>
          <div className="artist-label">Mat color</div>
          <div className="artist-paints">
            {mats.map((mat) => (
              <button
                type="button"
                aria-label={mat}
                title={mat}
                key={mat}
                data-mat={mat}
                disabled={frame.style === 'Bare'}
                aria-pressed={mat === frame.mat}
                onClick={() => update({ mat })}
              >
                {mat === frame.mat && <Check aria-hidden size={16} />}
              </button>
            ))}
          </div>
        </div>
        {frame.source === 'Photo' && (
          <>
            <div>
              <div className="artist-label">Photo fit</div>
              <div className="artist-segment">
                <button
                  type="button"
                  aria-pressed={!frame.fill}
                  onClick={() => update(center)}
                >
                  Full image
                </button>
                <button
                  type="button"
                  aria-pressed={frame.fill}
                  onClick={() => update({ fill: true })}
                >
                  Fill frame
                </button>
              </div>
            </div>
            {frame.fill && (
              <>
                {slider('zoom', 'Zoom', 100, 200)}
                {slider('x', 'Horizontal focus', 0, 100)}
                {slider('y', 'Vertical focus', 0, 100)}
              </>
            )}
          </>
        )}
      </fieldset>
      <div className="artist-footer">
        <div className="artist-save-options">
          {frame.photo && (
            <Button
              variant="link"
              disabled={busy}
              onClick={() =>
                update({ source: 'Catalog', photo: undefined, ...center })
              }
            >
              Remove local photo
            </Button>
          )}
          <Checkbox
            label="Use this frame, size and mat as the default for other artists"
            checked={makeDefault}
            onChange={(e) => setDefault(e.target.checked)}
          />
        </div>
        <p className="artist-note">
          {frame.source === 'Photo' && frame.fill
            ? 'Drag the photo to reposition it. '
            : ''}
          Frame settings for {name} follow your archive. Photos and their crop
          stay in this browser, including after sign-out.
        </p>
      </div>
      {error && (
        <Notice tone="error" role="alert">
          {error}
        </Notice>
      )}
    </section>
  );
}
