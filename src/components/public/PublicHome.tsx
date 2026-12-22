import { defaultFilters, filterQuery } from '../../home-bootstrap';
import { PreferenceContext } from '../../preferences';
import { ReadOnlyContext } from '../../read-only';
import { createFormatterCache } from '../../shared/intl-cache';
import type { PublicHomeBootstrap } from '../../shared/public-page';
import { useTheme } from '../../theme';
import { Brand } from '../Brand';
import { Home } from '../home/Home';
import { useReduceMotionAttribute } from '../motion/motion-preference';
import { ThemeToggle } from '../ThemeToggle';
import './public-home.css';

const updatedDateFormat = createFormatterCache(
  (timeZone: string) =>
    new Intl.DateTimeFormat('en', {
      dateStyle: 'long',
      timeZone,
    }),
);
const updated = (builtAt: string, timezone: string) =>
  updatedDateFormat.get(timezone).format(new Date(builtAt));

function Shell({ initial }: { initial: PublicHomeBootstrap }) {
  const appearance = useTheme();
  useReduceMotionAttribute();
  const { timezone, built_at } = initial;
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="app-bar public-bar">
        <Brand />
        <ThemeToggle {...appearance} />
      </header>
      <div className="app-workspace">
        <main
          className="main"
          id="main-content"
          data-section="home"
          tabIndex={-1}
        >
          <header className="public-header">
            <h1>Shared listening history</h1>
            <p className="public-updated">
              Updated{' '}
              <time dateTime={built_at}>{updated(built_at, timezone)}</time>
            </p>
          </header>
          <Home
            query={filterQuery(defaultFilters(timezone))}
            timezone={timezone}
          />
        </main>
      </div>
    </div>
  );
}

export function PublicHome({ initial }: { initial: PublicHomeBootstrap }) {
  return (
    <ReadOnlyContext value={initial.frames}>
      <PreferenceContext value={null}>
        <Shell initial={initial} />
      </PreferenceContext>
    </ReadOnlyContext>
  );
}
