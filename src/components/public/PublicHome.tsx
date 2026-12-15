import { QueryClient } from '@tanstack/react-query';
import { defaultFilters, filterQuery } from '../../home-bootstrap';
import { PreferenceContext } from '../../preferences';
import { ReadOnlyContext } from '../../read-only';
import type { PublicHomeBootstrap } from '../../shared/public-page';
import { useTheme } from '../../theme';
import { Brand } from '../Brand';
import { Home } from '../home/Home';
import { useReduceMotionAttribute } from '../motion/motion-preference';
import { ThemeToggle } from '../ThemeToggle';
import './public-home.css';

export function createPublicClient(initial: PublicHomeBootstrap) {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: Infinity,
        gcTime: Infinity,
        retry: false,
        queryFn: () => {
          throw new Error('The public page makes no requests.');
        },
      },
    },
  });
  client.setQueryData(
    ['home-timeline', filterQuery(defaultFilters(initial.timezone))],
    { ...initial.timeline, revision: '' },
  );
  return client;
}

const updated = (builtAt: string, timezone: string) =>
  new Intl.DateTimeFormat('en', {
    dateStyle: 'long',
    timeZone: timezone,
  }).format(new Date(builtAt));

function Shell({ initial }: { initial: PublicHomeBootstrap }) {
  const appearance = useTheme();
  useReduceMotionAttribute();
  const { timezone, built_at } = initial;
  return (
    <div className="app-shell">
      <header className="app-bar public-bar">
        <Brand />
        <ThemeToggle {...appearance} />
      </header>
      <div className="app-workspace">
        <main className="main" id="main-content" data-section="home">
          <Home
            query={filterQuery(defaultFilters(timezone))}
            timezone={timezone}
          />
          <p className="public-updated">
            Updated{' '}
            <time dateTime={built_at}>{updated(built_at, timezone)}</time>
          </p>
        </main>
      </div>
    </div>
  );
}

export function PublicHome({ initial }: { initial: PublicHomeBootstrap }) {
  return (
    <ReadOnlyContext.Provider value={initial.frames}>
      <PreferenceContext.Provider value={null}>
        <Shell initial={initial} />
      </PreferenceContext.Provider>
    </ReadOnlyContext.Provider>
  );
}
