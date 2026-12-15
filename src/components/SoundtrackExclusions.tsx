import { useId, useState } from 'react';

export interface ExclusionChoice {
  key: string;
  name: string;
}

/** A type-ahead list of things to leave out of the video, shown as chips. */
export function SoundtrackExclusions({
  label,
  noun,
  choices,
  selected,
  onChange,
}: {
  label: string;
  /** Singular, lower case: "genre", "artist". */
  noun: string;
  choices: ExclusionChoice[];
  selected: string[];
  onChange: (keys: string[]) => void;
}) {
  const id = useId();
  const [query, setQuery] = useState('');
  const typed = query.trim().toLocaleLowerCase();
  const matches = typed
    ? choices
        .filter(
          (choice) =>
            choice.name.toLocaleLowerCase().includes(typed) &&
            !selected.includes(choice.key),
        )
        .sort(
          (a, b) =>
            Number(b.name.toLocaleLowerCase().startsWith(typed)) -
            Number(a.name.toLocaleLowerCase().startsWith(typed)),
        )
        .slice(0, 8)
    : [];
  const names = new Map(choices.map((choice) => [choice.key, choice.name]));
  function add(key: string) {
    onChange([...selected, key].sort());
    setQuery('');
  }
  return (
    <div className="soundtrack-exclusions">
      <label>
        {label}
        <input
          type="search"
          role="combobox"
          aria-expanded={matches.length > 0}
          aria-controls={id}
          aria-autocomplete="list"
          autoComplete="off"
          placeholder={
            choices.length
              ? `Type ${noun === 'artist' ? 'an' : 'a'} ${noun}…`
              : `No ${noun}s saved yet`
          }
          disabled={!choices.length}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            if (matches.length) add(matches[0].key);
          }}
        />
      </label>
      <ul
        id={id}
        role="listbox"
        aria-label={`Matching ${noun}s`}
        hidden={!matches.length}
      >
        {matches.map((choice) => (
          <li key={choice.key} role="option" aria-selected={false}>
            <button type="button" onClick={() => add(choice.key)}>
              {choice.name}
            </button>
          </li>
        ))}
      </ul>
      {typed && !matches.length && (
        <p className="muted" role="status">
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
}
