import { useReadOnly } from '../read-only';

export function Brand() {
  const Mark = useReadOnly() ? 'span' : 'a';
  return (
    <Mark {...(Mark === 'a' && { href: '/' })} className="app-brand">
      <svg width="34" height="32" viewBox="0 0 36 32" aria-hidden="true">
        <path
          d="M4 14l-1 5m9-11L9 24M20.5 4 15.5 28M27 9l-3 14m9-10-1.5 6"
          fill="none"
          stroke="currentColor"
          strokeWidth="5"
          strokeLinecap="round"
        />
      </svg>
      Music Stats
    </Mark>
  );
}
