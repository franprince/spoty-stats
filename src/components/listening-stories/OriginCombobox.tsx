import {
  useId,
  useState,
  type Dispatch,
  type FocusEvent,
  type KeyboardEventHandler,
  type ReactNode,
  type SetStateAction,
} from 'react';

/** Brings a just-opened popup on screen (above the phone tab bar via its scroll margin). */
function revealPopup(node: HTMLElement | null) {
  node?.scrollIntoView?.({ block: 'nearest' });
}

/** Scrolls only the listbox (never the page) to keep the active option visible. */
function keepActiveOptionVisible(node: HTMLElement | null) {
  const list = node?.parentElement;
  if (!node || !list) return;
  const top = node.offsetTop;
  const bottom = top + node.offsetHeight;
  if (top < list.scrollTop) list.scrollTop = top;
  else if (bottom > list.scrollTop + list.clientHeight)
    list.scrollTop = bottom - list.clientHeight;
}

export interface OriginComboboxControls {
  setOpen: Dispatch<SetStateAction<boolean>>;
  setActiveIndex: Dispatch<SetStateAction<number>>;
}

export interface UseOriginComboboxOptions {
  optionCount: number;
  onSelectIndex: (index: number, controls: OriginComboboxControls) => void;
  disabled?: boolean;
  openOnFocus?: boolean;
  preventEnterSubmit?: boolean;
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
}

// eslint-disable-next-line react-refresh/only-export-components -- local combobox hook paired with its listbox
export function useOriginCombobox({
  optionCount,
  onSelectIndex,
  disabled = false,
  openOnFocus = true,
  preventEnterSubmit = false,
  onKeyDown,
}: UseOriginComboboxOptions) {
  const inputId = useId();
  const listboxId = useId();
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const clampedIndex =
    !disabled && optionCount > 0 ? Math.min(activeIndex, optionCount - 1) : -1;

  const controls: OriginComboboxControls = { setOpen, setActiveIndex };

  const wrapperProps = {
    onBlur: (event: FocusEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null))
        setOpen(false);
    },
  };

  const inputProps = {
    id: inputId,
    type: 'text' as const,
    role: 'combobox' as const,
    'aria-expanded': open,
    'aria-controls': listboxId,
    'aria-autocomplete': 'list' as const,
    'aria-disabled': disabled || undefined,
    'aria-activedescendant':
      open && clampedIndex >= 0
        ? `${listboxId}-option-${clampedIndex}`
        : undefined,
    autoComplete: 'off' as const,
    onFocus: () => {
      if (openOnFocus) {
        setOpen(true);
        setActiveIndex(0);
      }
    },
    onClick: () => {
      if (!open) {
        setOpen(true);
        setActiveIndex(0);
      }
    },
    onKeyDown: ((event) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (!open) {
          setOpen(true);
          setActiveIndex(0);
        } else if (optionCount > 0) {
          setActiveIndex((prev) => (prev + 1) % optionCount);
        }
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (!open) {
          setOpen(true);
          setActiveIndex(Math.max(0, optionCount - 1));
        } else if (optionCount > 0) {
          setActiveIndex((prev) => (prev - 1 + optionCount) % optionCount);
        }
      } else if (
        event.key === 'Enter' &&
        (preventEnterSubmit ? open || disabled : open && clampedIndex >= 0)
      ) {
        event.preventDefault();
        if (clampedIndex >= 0) onSelectIndex(clampedIndex, controls);
      } else if (event.key === 'Escape' && open) {
        event.preventDefault();
        setOpen(false);
      } else if (event.key === 'Tab') {
        setOpen(false);
      } else {
        onKeyDown?.(event);
      }
    }) satisfies KeyboardEventHandler<HTMLInputElement>,
  };

  return {
    inputId,
    listboxId,
    open,
    setOpen,
    activeIndex,
    setActiveIndex,
    clampedIndex,
    wrapperProps,
    inputProps,
  };
}

export interface OriginComboboxListboxProps<T> {
  open: boolean;
  listboxId: string;
  label: string;
  className?: string;
  options: readonly T[];
  activeIndex: number;
  getOptionKey: (option: T) => string;
  renderOption: (option: T) => ReactNode;
  onActiveIndexChange: (index: number) => void;
  onSelectOption: (option: T) => void;
  footer?: ReactNode;
}

export function OriginComboboxListbox<T>({
  open,
  listboxId,
  label,
  className = 'story-combobox-list',
  options,
  activeIndex,
  getOptionKey,
  renderOption,
  onActiveIndexChange,
  onSelectOption,
  footer,
}: OriginComboboxListboxProps<T>) {
  if (!open) return null;

  return (
    <div
      id={listboxId}
      ref={revealPopup}
      role="listbox"
      aria-label={label}
      className={className}
    >
      {options.map((option, index) => {
        const isActive = index === activeIndex;
        return (
          <div
            key={getOptionKey(option)}
            id={`${listboxId}-option-${index}`}
            ref={isActive ? keepActiveOptionVisible : undefined}
            role="option"
            aria-selected={isActive}
            className={
              isActive
                ? 'story-combobox-option is-active'
                : 'story-combobox-option'
            }
            onMouseEnter={() => onActiveIndexChange(index)}
            onMouseDown={(event) => {
              event.preventDefault();
              onSelectOption(option);
            }}
          >
            {renderOption(option)}
          </div>
        );
      })}
      {footer != null && (
        <div className="story-combobox-footer" aria-live="polite">
          {footer}
        </div>
      )}
    </div>
  );
}
