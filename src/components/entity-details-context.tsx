import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  EntityDetailsDialog,
  type EntityDetailTarget,
} from './EntityDetailsDialog';

export type EntityDetailsController = {
  openEntityDetails: (target: EntityDetailTarget) => void;
  openArtistJourney?: (artistKey: string) => void;
};

const EntityDetailsContext = createContext<EntityDetailsController | null>(
  null,
);

/**
 * Provides an app-level entity details modal controller. If already nested
 * inside a parent provider, passes through without mounting a second modal.
 */
export function EntityDetailsProvider({
  query,
  timezone,
  onOpenJourney,
  children,
}: {
  query: string;
  timezone: string;
  onOpenJourney?: (artistKey: string) => void;
  children: ReactNode;
}) {
  const existing = useContext(EntityDetailsContext);
  const [detail, setDetail] = useState<EntityDetailTarget | null>(null);

  const openEntityDetails = useCallback((target: EntityDetailTarget) => {
    setDetail(target);
  }, []);

  const closeEntityDetails = useCallback(() => {
    setDetail(null);
  }, []);

  const openArtistJourney = useMemo(
    () =>
      onOpenJourney
        ? (artistKey: string) => {
            setDetail(null);
            onOpenJourney(artistKey);
          }
        : undefined,
    [onOpenJourney],
  );

  const value = useMemo<EntityDetailsController>(
    () => ({
      openEntityDetails,
      openArtistJourney,
    }),
    [openEntityDetails, openArtistJourney],
  );

  if (existing) return children;

  return (
    <EntityDetailsContext value={value}>
      {children}
      <EntityDetailsDialog
        detail={detail}
        query={query}
        timezone={timezone}
        onClose={closeEntityDetails}
        onOpenJourney={openArtistJourney}
      />
    </EntityDetailsContext>
  );
}

/**
 * Reads the shared entity details controller when available.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useEntityDetails(): EntityDetailsController | null {
  return useContext(EntityDetailsContext);
}
