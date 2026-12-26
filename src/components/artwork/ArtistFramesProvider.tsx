import { useMemo, type ReactNode } from 'react';
import { useReadOnly } from '../../read-only';
import {
  ArtistFramesContext,
  useFrameKeys,
  useStored,
  type ArtistFramesContextValue,
  type Finish,
} from './frames';

const DISABLED_FRAMES: ArtistFramesContextValue = {
  keys: undefined,
  defaultFinish: undefined,
  readOnly: true,
};

function ActiveArtistFramesProvider({ children }: { children: ReactNode }) {
  const keys = useFrameKeys(true);
  const hasDefault = Boolean(keys.data?.has('default'));
  const defaults = useStored<Finish>('default', hasDefault);
  const value = useMemo<ArtistFramesContextValue>(
    () => ({
      keys: keys.data,
      defaultFinish: defaults.data,
      readOnly: false,
    }),
    [keys.data, defaults.data],
  );
  return <ArtistFramesContext value={value}>{children}</ArtistFramesContext>;
}

export function ArtistFramesProvider({
  children,
  readOnly: readOnlyProp = false,
}: {
  children: ReactNode;
  readOnly?: boolean;
}) {
  const readOnlyContext = useReadOnly();
  const readOnly = readOnlyProp || Boolean(readOnlyContext);
  if (readOnly || typeof indexedDB === 'undefined') {
    return (
      <ArtistFramesContext value={DISABLED_FRAMES}>
        {children}
      </ArtistFramesContext>
    );
  }
  return <ActiveArtistFramesProvider>{children}</ActiveArtistFramesProvider>;
}
