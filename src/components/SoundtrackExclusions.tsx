import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';

export interface ExclusionChoice {
  key: string;
  name: string;
}

const MAX_MATCHES = 8;
const EMPTY_MATCHES: ExclusionChoice[] = [];

/** A type-ahead list of things to leave out of the video, shown as chips. */
export const SoundtrackExclusions = memo(function SoundtrackExclusions({
  label,
  noun,
  choices,
  selected,
  onChange,
  loading = false,
  error = false,
}: {
  label: string;
  /** Singular, lower case: "genre", "artist". */
  noun: string;
  choices: ExclusionChoice[];
  selected: string[];
  onChange: (keys: string[]) => void;
  loading?: boolean;
  error?: boolean;
}) {
  const id = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const { normalizedChoices, names } = useMemo(() => {
    const normalized = new Array<{
      choice: ExclusionChoice;
      lowerName: string;
    }>(choices.length);
    const map = new Map<string, string>();
    for (let i = 0; i < choices.length; i++) {
      const choice = choices[i];
      normalized[i] = {
        choice,
        lowerName: choice.name.toLocaleLowerCase(),
      };
      map.set(choice.key, choice.name);
    }
    return { normalizedChoices: normalized, names: map };
  }, [choices]);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const typed = useMemo(() => query.trim().toLocaleLowerCase(), [query]);
  const matches = useMemo(() => {
    if (!typed) return EMPTY_MATCHES;
    const prefix: ExclusionChoice[] = [];
    const substring: ExclusionChoice[] = [];
    for (let i = 0; i < normalizedChoices.length; i++) {
      const { choice, lowerName } = normalizedChoices[i];
      if (selectedSet.has(choice.key)) continue;
      if (lowerName.startsWith(typed)) {
        prefix.push(choice);
        if (prefix.length === MAX_MATCHES) return prefix;
      } else if (
        substring.length < MAX_MATCHES - prefix.length &&
        lowerName.includes(typed)
      ) {
        substring.push(choice);
      }
    }
    if (prefix.length === 0) return substring;
    if (substring.length === 0) return prefix;
    return prefix.concat(substring.slice(0, MAX_MATCHES - prefix.length));
  }, [normalizedChoices, typed, selectedSet]);
  const isOpen = open && matches.length > 0;
  const safeActiveIndex =
    isOpen && activeIndex >= 0 && activeIndex < matches.length
      ? activeIndex
      : -1;
  const activeOptionId =
    safeActiveIndex >= 0 ? `${id}-option-${safeActiveIndex}` : undefined;
  useEffect(() => {
    if (!open) return;
    function handleOutsidePointer(event: PointerEvent | MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
        setActiveIndex(-1);
      }
    }
    document.addEventListener('pointerdown', handleOutsidePointer);
    document.addEventListener('mousedown', handleOutsidePointer);
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointer);
      document.removeEventListener('mousedown', handleOutsidePointer);
    };
  }, [open]);
  function add(key: string) {
    onChange([...selected, key].sort());
    setQuery('');
    setOpen(false);
    setActiveIndex(-1);
  }
  return (
    <div
      ref={containerRef}
      className="soundtrack-exclusions"
      onBlur={(event) => {
        if (
          !event.relatedTarget ||
          !containerRef.current?.contains(event.relatedTarget as Node)
        ) {
          setOpen(false);
          setActiveIndex(-1);
        }
      }}
    >
      <label>
        {label}
        <input
          type="search"
          role="combobox"
          aria-expanded={isOpen}
          aria-controls={id}
          aria-activedescendant={activeOptionId}
          aria-autocomplete="list"
          autoComplete="off"
          aria-busy={loading || undefined}
          placeholder={
            loading
              ? `Loading ${noun}s…`
              : error
                ? `Couldn't load ${noun}s`
                : choices.length
                  ? `Type ${noun === 'artist' ? 'an' : 'a'} ${noun}…`
                  : `No ${noun}s saved yet`
          }
          disabled={loading || error || !choices.length}
          value={query}
          onFocus={() => {
            if (matches.length > 0) setOpen(true);
          }}
          onChange={(event) => {
            const next = event.target.value;
            setQuery(next);
            setOpen(next.trim().length > 0);
            setActiveIndex(-1);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              if (!matches.length) return;
              event.preventDefault();
              if (!isOpen) {
                setOpen(true);
                setActiveIndex(0);
              } else {
                setActiveIndex((prev) =>
                  prev < 0 || prev >= matches.length - 1 ? 0 : prev + 1,
                );
              }
              return;
            }
            if (event.key === 'ArrowUp') {
              if (!matches.length) return;
              event.preventDefault();
              if (!isOpen) {
                setOpen(true);
                setActiveIndex(matches.length - 1);
              } else {
                setActiveIndex((prev) =>
                  prev <= 0 ? matches.length - 1 : prev - 1,
                );
              }
              return;
            }
            if (event.key === 'Home') {
              if (!isOpen) return;
              event.preventDefault();
              setActiveIndex(0);
              return;
            }
            if (event.key === 'End') {
              if (!isOpen) return;
              event.preventDefault();
              setActiveIndex(matches.length - 1);
              return;
            }
            if (event.key === 'Tab') {
              // Let focus move on; the list closes behind it.
              setOpen(false);
              setActiveIndex(-1);
              return;
            }
            if (event.key === 'Escape') {
              if (!isOpen) return;
              event.preventDefault();
              setOpen(false);
              setActiveIndex(-1);
              return;
            }
            if (event.key === 'Enter') {
              event.preventDefault();
              if (!isOpen) return;
              const target =
                matches[safeActiveIndex >= 0 ? safeActiveIndex : 0];
              if (target) add(target.key);
            }
          }}
        />
      </label>
      <ul
        id={id}
        role="listbox"
        aria-label={`Matching ${noun}s`}
        hidden={!isOpen}
      >
        {matches.map((choice, index) => (
          <li
            key={choice.key}
            id={`${id}-option-${index}`}
            role="option"
            aria-selected={index === safeActiveIndex}
          >
            {/* Options are picked with the arrow keys from the input, so they
                are not tab stops (WAI-ARIA combobox pattern). */}
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => add(choice.key)}
            >
              {choice.name}
            </button>
          </li>
        ))}
      </ul>
      {typed && !matches.length && (
        <p className="ui-muted" role="status">
          No matching {noun} in your archive.
        </p>
      )}
      {selected.length > 0 && (
        <ul className="ui-chips" aria-label={`Excluded ${noun}s`}>
          {selected.map((key) => {
            const name = names.get(key) ?? key;
            return (
              <li key={key}>
                <button
                  type="button"
                  className="ui-chip"
                  aria-pressed="true"
                  aria-label={'Stop excluding ' + name}
                  onClick={() => onChange(selected.filter((k) => k !== key))}
                >
                  {name} ×
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
});
