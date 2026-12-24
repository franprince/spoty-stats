import { Suspense, useEffect, useRef } from 'react';
import { lazyWithRetry } from '../../lib/lazy-recovery';
import { ErrorBoundary } from '../ui';
import type { FrameControl } from './frames';

const FrameEditor = lazyWithRetry(
  () =>
    import('./FrameEditor').then((module) => ({
      default: module.FrameEditor,
    })),
  { key: 'frame-editor' },
);

export function FrameEditorPanel({
  artistKey,
  name,
  control,
}: {
  artistKey: string;
  name: string;
  control: FrameControl;
}) {
  return (
    <ErrorBoundary
      tier="widget"
      name="Artwork frame"
      resetKey={artistKey}
      onDismiss={control.cancel}
    >
      <Suspense fallback={null}>
        <FrameEditor key={artistKey} name={name} control={control} />
      </Suspense>
    </ErrorBoundary>
  );
}

// eslint-disable-next-line react-refresh/only-export-components -- focus-return hook paired with FrameEditorPanel
export function useFrameFocusReturn(
  artistKey: string | null,
  editing: boolean,
) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const activeKey = useRef<string | null>(null);
  useEffect(() => {
    if (activeKey.current && activeKey.current === artistKey && !editing) {
      triggerRef.current?.focus({ preventScroll: true });
    }
    activeKey.current = editing ? artistKey : null;
  }, [artistKey, editing]);
  return triggerRef;
}
