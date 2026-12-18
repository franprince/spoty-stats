import { useState, useEffect, useRef, type ChangeEvent } from 'react';
import { Check, ImagePlus } from 'lucide-react';
import { ArtistArt } from './ArtistArt';
import { Button, Checkbox, Notice } from '../ui';
import { useMotionPreference } from '../motion/motion-preference';
import { center, mats, styles, type FrameControl } from './frames';
import './frame-editor.css';

export function FrameEditor({
  control,
  name,
  artistKey,
  image,
}: {
  control: FrameControl;
  name: string;
  artistKey: string;
  image?: string | null;
}) {
  const { frame, update } = control;
  const { reducedMotion } = useMotionPreference();
  const editor = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const reducedMotionRef = useRef(reducedMotion);
  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    const panel = editor.current;
    const box = panel?.getBoundingClientRect();
    if (panel && box && (box.top < 0 || box.bottom > window.innerHeight)) {
      panel.scrollIntoView?.({
        block: 'start',
        behavior: reducedMotionRef.current ? 'auto' : 'smooth',
      });
    }
  }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [makeDefault, setDefault] = useState(false);
  async function save() {
    setBusy(true);
    setError('');
    try {
      await control.save(makeDefault);
    } catch {
      setError(
        'Could not save this frame. Check your connection and browser storage, then try again.',
      );
    } finally {
      setBusy(false);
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
    setBusy(true);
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
      setBusy(false);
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
        <div className="artist-preview" aria-hidden>
          <ArtistArt
            control={control}
            artistKey={artistKey}
            name={name}
            image={image}
            alt=""
          />
        </div>
        <div className="artist-actions">
          <h3 ref={heading} tabIndex={-1}>
            Artwork frame
          </h3>
          <Button
            variant="quiet"
            disabled={busy}
            onClick={() => {
              control.reset();
              setDefault(false);
              setError('');
            }}
          >
            Reset
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => void save()}>
            <Check size={16} aria-hidden />
            Done
          </Button>
        </div>
      </div>
      <fieldset disabled={busy} className="artist-options-grid">
        <div>
          <div className="artist-label">
            Image
            <label className="artist-upload">
              <ImagePlus size={15} aria-hidden />
              Choose photo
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
        {slider('size', 'Artwork size', 20, 32)}
        {slider('pad', 'Mat width', 0, 15, frame.style === 'Bare')}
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
      <p>
        {frame.source === 'Photo' && frame.fill
          ? 'Drag the photo to reposition it. '
          : ''}
        Frame settings for {name} follow your archive. Photos and their crop
        stay in this browser, including after sign-out. Choose Reset and then
        Done to remove this artist’s custom frame and photo.
      </p>
      {error && (
        <Notice tone="error" role="alert">
          {error}
        </Notice>
      )}
    </section>
  );
}
