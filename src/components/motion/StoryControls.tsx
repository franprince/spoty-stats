import { useMotionPreference } from './motion-preference';
import type { StoryPlayback } from './useStoryPlayback';
import './motion.css';

export function MotionPreference() {
  const { appReduced, setAppReduced } = useMotionPreference();
  return (
    <label className="motion-preference">
      <input
        type="checkbox"
        checked={appReduced}
        onChange={(e) => setAppReduced(e.target.checked)}
      />{' '}
      Reduce graph motion
    </label>
  );
}
export function StoryControls({
  playback: p,
  label = 'Story position',
  valueLabel,
}: {
  playback: StoryPlayback;
  label?: string;
  valueLabel?: string;
}) {
  return (
    <div className="story-controls" aria-label="Story playback">
      <button
        type="button"
        disabled={p.reducedMotion || p.count < 2}
        onClick={p.playing ? p.pause : p.play}
      >
        {p.playing ? 'Pause' : 'Play'}
      </button>
      <button
        type="button"
        disabled={p.reducedMotion || p.count < 2}
        onClick={p.replay}
      >
        Replay
      </button>
      <button
        type="button"
        aria-label="Previous step"
        disabled={p.index === 0}
        onClick={() => p.seek(p.index - 1)}
      >
        ←
      </button>
      <label>
        {label}
        <input
          type="range"
          min={0}
          max={Math.max(0, p.count - 1)}
          step={1}
          value={p.index}
          disabled={p.count < 2}
          aria-valuetext={valueLabel}
          onChange={(e) => p.seek(Number(e.target.value))}
        />
      </label>
      <button
        type="button"
        aria-label="Next step"
        disabled={p.index >= p.count - 1}
        onClick={() => p.seek(p.index + 1)}
      >
        →
      </button>
      <span>{valueLabel}</span>
      <span className="story-announcement" role="status">
        {!p.playing && valueLabel
          ? `Selected ${valueLabel}${p.index === p.count - 1 ? ' · Complete' : ''}`
          : ''}
      </span>
      {p.reducedMotion && (
        <small>Reduced motion: use the steps or scrubber.</small>
      )}
    </div>
  );
}
