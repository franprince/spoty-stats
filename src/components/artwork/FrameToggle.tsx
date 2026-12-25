import type { Ref } from 'react';
import { Frame as FrameIcon } from 'lucide-react';
import { Button } from '../ui';
import type { FrameControl } from './frames';
import './art.css';

export function FrameToggle({
  control,
  buttonRef,
}: {
  control: FrameControl;
  buttonRef?: Ref<HTMLButtonElement>;
}) {
  return (
    <Button
      ref={buttonRef}
      className="artist-toggle"
      disabled={!control.ready}
      aria-expanded={false}
      onClick={control.open}
    >
      <FrameIcon size={16} aria-hidden />
      Frame art
    </Button>
  );
}
