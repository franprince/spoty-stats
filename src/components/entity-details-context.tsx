import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { RotateCcw, X } from 'lucide-react';
import { refreshAfterExclusion } from '../analytics-queries';
import { api } from '../api';
import type { ListeningExclusion } from '../shared/exclusions';
import {
  EntityDetailsDialog,
  type EntityDetailTarget,
} from './EntityDetailsDialog';
import {
  Button,
  focusRecoveryTarget,
  IconButton,
  useFocusOnTransition,
} from './ui';

export type EntityDetailsController = {
  openEntityDetails: (target: EntityDetailTarget) => void;
  openArtistJourney?: (artistKey: string) => void;
  openActivityDay?: (day: string) => void;
  openLifeChapter?: (chapterId: string) => void;
  notifyExcluded?: (
    exclusion: ListeningExclusion,
    opener?: HTMLElement | null,
  ) => void;
};

type ExclusionToastState = {
  key: number;
  exclusion: ListeningExclusion;
  phase: 'excluded' | 'undoing' | 'restored' | 'error';
  error: string;
};

const EXCLUDED_AUTO_DISMISS_MS = 8000;
const RESTORED_AUTO_DISMISS_MS = 4000;

const EntityDetailsContext = createContext<EntityDetailsController | null>(
  null,
);

function ExclusionToast({
  toast,
  toastRef,
  undoButtonRef,
  onUndoStart,
  onUndoSuccess,
  onUndoError,
  onDismiss,
  onPauseChange,
}: {
  toast: ExclusionToastState;
  toastRef: RefObject<HTMLDivElement | null>;
  undoButtonRef: RefObject<HTMLButtonElement | null>;
  onUndoStart: (key: number) => void;
  onUndoSuccess: (key: number, recoverFocus: boolean) => void;
  onUndoError: (key: number, message: string) => void;
  onDismiss: () => void;
  onPauseChange: (paused: boolean) => void;
}) {
  const client = useQueryClient();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    onPauseChange(hovered || focused);
  }, [hovered, focused, onPauseChange]);

  const handleUndo = async () => {
    const { key, exclusion } = toast;
    const undoHadFocus =
      focused ||
      Boolean(
        typeof document !== 'undefined' &&
        toastRef.current?.contains(document.activeElement),
      );
    onUndoStart(key);
    try {
      await api('/api/exclusions', {
        method: 'DELETE',
        body: JSON.stringify({ id: exclusion.id }),
      });
      await refreshAfterExclusion(client);
      const active =
        typeof document !== 'undefined' ? document.activeElement : null;
      const focusInsideToast = Boolean(toastRef.current?.contains(active));
      const focusLostToBody =
        active === null ||
        active === document.body ||
        active === document.documentElement;
      const shouldRecoverFocus =
        focusInsideToast || (undoHadFocus && focusLostToBody);
      setFocused(false);
      onUndoSuccess(key, shouldRecoverFocus);
    } catch (error) {
      onUndoError(
        key,
        error instanceof Error
          ? error.message
          : 'Could not undo the exclusion.',
      );
    }
  };

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setFocused(false);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onDismiss();
    }
  };

  const isError = toast.phase === 'error';
  const isRestored = toast.phase === 'restored';
  const isPending = toast.phase === 'undoing';
  const message = isError
    ? toast.error
    : isRestored
      ? `Restored “${toast.exclusion.name}” to listening calculations.`
      : `Excluded “${toast.exclusion.name}” from listening calculations.`;

  return (
    <div
      ref={toastRef}
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? undefined : 'polite'}
      className={isError ? 'ui-toast is-error' : 'ui-toast'}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
    >
      <p className="ui-toast-message">{message}</p>
      <div className="ui-toast-actions">
        {!isRestored && (
          <Button
            ref={undoButtonRef}
            size="compact"
            className="ui-toast-undo"
            disabled={isPending}
            onClick={() => void handleUndo()}
          >
            <RotateCcw size={14} aria-hidden="true" />
            <span>{isPending ? 'Undoing…' : 'Undo'}</span>
          </Button>
        )}
        <IconButton
          label="Dismiss notification"
          variant="quiet"
          size="compact"
          onClick={onDismiss}
        >
          <X size={14} aria-hidden="true" />
        </IconButton>
      </div>
    </div>
  );
}

/**
 * Provides an app-level entity details modal controller. If already nested
 * inside a parent provider, passes through without mounting a second modal.
 */
export function EntityDetailsProvider({
  query,
  timezone,
  onOpenJourney,
  onOpenActivityDay,
  onOpenLifeChapter,
  children,
}: {
  query: string;
  timezone: string;
  onOpenJourney?: (artistKey: string) => void;
  onOpenActivityDay?: (day: string) => void;
  onOpenLifeChapter?: (chapterId: string) => void;
  children: ReactNode;
}) {
  const existing = useContext(EntityDetailsContext);
  const [detail, setDetail] = useState<EntityDetailTarget | null>(null);
  const [toast, setToast] = useState<ExclusionToastState | null>(null);
  const [toastPaused, setToastPaused] = useState(false);

  const modalOpenerRef = useRef<HTMLElement | null>(null);
  const toastOpenerRef = useRef<HTMLElement | null>(null);
  const toastRef = useRef<HTMLDivElement | null>(null);
  const undoButtonRef = useRef<HTMLButtonElement | null>(null);
  const toastCounterRef = useRef(0);
  const activeToastKeyRef = useRef<number | null>(null);
  const lastFocusedToastKeyRef = useRef<number | null>(null);

  const openEntityDetails = useCallback((target: EntityDetailTarget) => {
    modalOpenerRef.current =
      typeof document !== 'undefined' &&
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setDetail(target);
  }, []);

  const closeEntityDetails = useCallback(() => {
    modalOpenerRef.current = null;
    setDetail(null);
  }, []);

  const notifyExcluded = useCallback(
    (exclusion: ListeningExclusion, opener?: HTMLElement | null) => {
      toastOpenerRef.current = opener ?? modalOpenerRef.current;
      modalOpenerRef.current = null;
      toastCounterRef.current += 1;
      const nextKey = toastCounterRef.current;
      activeToastKeyRef.current = nextKey;
      setDetail(null);
      setToastPaused(false);
      setToast({
        key: nextKey,
        exclusion,
        phase: 'excluded',
        error: '',
      });
    },
    [],
  );

  const handleOwnExcluded = useCallback(
    (exclusion: ListeningExclusion) => {
      notifyExcluded(exclusion, modalOpenerRef.current);
    },
    [notifyExcluded],
  );

  const restoreToastFocus = useCallback((opener: HTMLElement | null) => {
    if (typeof document === 'undefined') return;
    if (!focusRecoveryTarget(opener)) {
      focusRecoveryTarget(document.getElementById('main-content'));
    }
  }, []);

  const dismissToast = useCallback(() => {
    const hadFocus = Boolean(
      typeof document !== 'undefined' &&
      toastRef.current?.contains(document.activeElement),
    );
    const opener = toastOpenerRef.current;
    activeToastKeyRef.current = null;
    toastOpenerRef.current = null;
    lastFocusedToastKeyRef.current = null;
    setToast(null);
    setToastPaused(false);
    if (hadFocus) {
      restoreToastFocus(opener);
    }
  }, [restoreToastFocus]);

  const handleUndoStart = useCallback((key: number) => {
    setToast((current) =>
      current && current.key === key
        ? { ...current, phase: 'undoing', error: '' }
        : current,
    );
  }, []);

  const handleUndoSuccess = useCallback(
    (key: number, recoverFocus: boolean) => {
      if (activeToastKeyRef.current !== key) return;
      setToast((current) =>
        current && current.key === key
          ? { ...current, phase: 'restored', error: '' }
          : current,
      );
      if (recoverFocus) {
        restoreToastFocus(toastOpenerRef.current);
      }
    },
    [restoreToastFocus],
  );

  const handleUndoError = useCallback((key: number, message: string) => {
    setToast((current) =>
      current && current.key === key
        ? { ...current, phase: 'error', error: message }
        : current,
    );
  }, []);

  // Move keyboard focus to Undo when the toast opens or returns to retryable error.
  useFocusOnTransition(Boolean(toast), undoButtonRef);
  useFocusOnTransition(toast?.phase === 'error', undoButtonRef);

  // Also move focus to Undo when a second exclusion replaces an already-open toast.
  useEffect(() => {
    if (!toast) {
      lastFocusedToastKeyRef.current = null;
      return;
    }
    const previousKey = lastFocusedToastKeyRef.current;
    lastFocusedToastKeyRef.current = toast.key;
    if (previousKey !== null && previousKey !== toast.key) {
      focusRecoveryTarget(undoButtonRef.current);
    }
  }, [toast]);

  // Auto-dismiss excluded and restored notices when not paused.
  useEffect(() => {
    if (!toast || toastPaused) return;
    if (toast.phase !== 'excluded' && toast.phase !== 'restored') return;
    const delay =
      toast.phase === 'restored'
        ? RESTORED_AUTO_DISMISS_MS
        : EXCLUDED_AUTO_DISMISS_MS;
    const timer = window.setTimeout(() => {
      dismissToast();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [toast, toastPaused, dismissToast]);

  const openArtistJourney = useMemo(
    () =>
      onOpenJourney
        ? (artistKey: string) => {
            modalOpenerRef.current = null;
            setDetail(null);
            onOpenJourney(artistKey);
          }
        : undefined,
    [onOpenJourney],
  );

  const openActivityDay = useMemo(
    () =>
      onOpenActivityDay
        ? (day: string) => {
            modalOpenerRef.current = null;
            setDetail(null);
            onOpenActivityDay(day);
          }
        : undefined,
    [onOpenActivityDay],
  );

  const openLifeChapter = useMemo(
    () =>
      onOpenLifeChapter
        ? (chapterId: string) => {
            modalOpenerRef.current = null;
            setDetail(null);
            onOpenLifeChapter(chapterId);
          }
        : undefined,
    [onOpenLifeChapter],
  );

  const value = useMemo<EntityDetailsController>(
    () => ({
      openEntityDetails,
      openArtistJourney,
      openActivityDay,
      openLifeChapter,
      notifyExcluded,
    }),
    [
      openEntityDetails,
      openArtistJourney,
      openActivityDay,
      openLifeChapter,
      notifyExcluded,
    ],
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
        onOpenActivityDay={openActivityDay}
        onOpenLifeChapter={openLifeChapter}
        onExcluded={handleOwnExcluded}
      />
      {toast && (
        <ExclusionToast
          key={toast.key}
          toast={toast}
          toastRef={toastRef}
          undoButtonRef={undoButtonRef}
          onUndoStart={handleUndoStart}
          onUndoSuccess={handleUndoSuccess}
          onUndoError={handleUndoError}
          onDismiss={dismissToast}
          onPauseChange={setToastPaused}
        />
      )}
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
