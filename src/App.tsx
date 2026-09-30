import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { AnalyticsSkeleton, QueryFeedback } from './components/QueryFeedback';
import { refreshDependentAnalytics } from './analytics-queries';
import { useAnalyticsFreshness } from './analytics-freshness';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AudioLines,
  LogOut,
  ChevronRight,
  Clapperboard,
  Ellipsis,
} from 'lucide-react';
import { api, ApiError } from './api';
import type { DashboardReport, Filters, Report } from './shared/types';
import { ThemeToggle } from './components/ThemeToggle';
import { FilterBar } from './components/FilterBar';
import { useTheme } from './theme';
import type { SessionStatus } from './shared/auth';
import { navigation, readLocation } from './navigation';

const Rankings = lazy(() =>
  import('./components/Rankings').then((module) => ({
    default: module.Rankings,
  })),
);
const Activity = lazy(() =>
  import('./components/Activity').then((module) => ({
    default: module.Activity,
  })),
);
const Archive = lazy(() =>
  import('./components/Archive').then((module) => ({
    default: module.Archive,
  })),
);
const SignIn = lazy(() =>
  import('./components/SignIn').then((module) => ({ default: module.SignIn })),
);

const defaults: Filters = {
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  range: 'all',
  anchor: 'latest',
  from: '',
  to: '',
  content: 'music',
  minimum_ms: 0,
};
const Overview = lazy(() =>
  import('./components/Overview').then((module) => ({
    default: module.Overview,
  })),
);
const Insights = lazy(() =>
  import('./components/Insights').then((module) => ({
    default: module.Insights,
  })),
);
const Explore = lazy(() =>
  import('./components/Explore').then((module) => ({
    default: module.Explore,
  })),
);
const ListeningStories = lazy(() =>
  import('./components/ListeningStories').then((module) => ({
    default: module.ListeningStories,
  })),
);
const OnRepeat = lazy(() =>
  import('./components/OnRepeat').then((module) => ({
    default: module.OnRepeat,
  })),
);
function initialFilters(): Filters {
  try {
    const saved = JSON.parse(localStorage.getItem('archive-filters') || '{}');
    return { ...defaults, timezone: saved.timezone || defaults.timezone };
  } catch {
    return defaults;
  }
}
export default function App() {
  const appearance = useTheme();
  const client = useQueryClient();
  const session = useQuery({
    queryKey: ['session'],
    queryFn: () => api<SessionStatus>('/api/session'),
    retry: false,
  });
  const [location, setLocation] = useState(readLocation);
  const { tab, rankingKind } = location;
  const [menuOpen, setMenuOpen] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const restore = () => {
      setLocation(readLocation());
      setMenuOpen(false);
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);
  useEffect(() => {
    if (!menuOpen) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        moreButton.current?.focus();
      }
    };
    const outside = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        !event.target.closest('nav[aria-label="Main navigation"]')
      )
        setMenuOpen(false);
    };
    window.addEventListener('keydown', dismiss);
    window.addEventListener('pointerdown', outside);
    return () => {
      window.removeEventListener('keydown', dismiss);
      window.removeEventListener('pointerdown', outside);
    };
  }, [menuOpen]);
  useEffect(() => {
    document.title = `Music Stats — ${navigation.find((item) => item.id === tab)?.label || 'Overview'}`;
  }, [tab]);
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const freshness = useAnalyticsFreshness(
    !!session.data?.authenticated,
    filters.timezone,
  );
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const query = new URLSearchParams(
    Object.entries(filters).map(([key, value]) => [key, String(value)]),
  ).toString();
  const customValid =
    filters.range !== 'custom' ||
    (!!filters.from && !!filters.to && filters.from <= filters.to);
  const needsReport = [
    'overview',
    'insights',
    'explore',
    'rankings',
    'on-repeat',
  ].includes(tab);
  const reportQuery = tab === 'insights' ? query : query + '&insights=0';
  const report = useQuery({
    queryKey: ['report', reportQuery],
    queryFn: ({ signal }) =>
      api<DashboardReport | Report>('/api/report?' + reportQuery, { signal }),
    enabled: !!session.data?.authenticated && customValid && needsReport,
    retry: (failures, error) => {
      if (error instanceof ApiError) {
        if ([502, 503, 504].includes(error.status)) return failures < 5;
        if (error.status >= 400 && error.status < 500) return false;
      }
      return failures < 1;
    },
    retryDelay: 5000,
  });
  const recoveringReport =
    report.isFetching &&
    report.failureReason instanceof ApiError &&
    [502, 503, 504].includes(report.failureReason.status);
  const lastRevision = useRef<number | undefined>(undefined);
  const revision = report.data?.coverage.revision;
  useEffect(() => {
    if (revision === undefined) return;
    if (lastRevision.current !== undefined && lastRevision.current !== revision)
      void refreshDependentAnalytics(client);
    lastRevision.current = revision;
  }, [client, revision]);
  function navigate(next: string, kind?: 'tracks' | 'artists' | 'albums') {
    const url = new URL(window.location.href);
    url.searchParams.set('tab', next);
    if (next === 'rankings' && kind) url.searchParams.set('kind', kind);
    else url.searchParams.delete('kind');
    if (url.href !== window.location.href) history.pushState(null, '', url);
    setLocation(readLocation());
    setMenuOpen(false);
    document.scrollingElement?.scrollTo?.({ top: 0, behavior: 'instant' });
  }
  function update<K extends keyof Filters>(key: K, value: Filters[K]) {
    setFilters((old) => ({ ...old, [key]: value }));
    if (key === 'timezone')
      localStorage.setItem(
        'archive-filters',
        JSON.stringify({ timezone: value }),
      );
  }
  if (session.isPending)
    return (
      <main className="login">
        <ThemeToggle {...appearance} />
        <p>Opening your archive…</p>
      </main>
    );
  if (session.error)
    return (
      <main className="login">
        <ThemeToggle {...appearance} />
        <h1>Archive unavailable</h1>
        <p role="alert">{session.error.message}</p>
        <button onClick={() => void session.refetch()}>Try again</button>
        <p>In development, start both the Vite and Bun servers.</p>
      </main>
    );
  if (!session.data?.authenticated)
    return (
      <Suspense
        fallback={
          <main className="login" role="status">
            Opening Music Stats…
          </main>
        }
      >
        <SignIn
          session={session.data}
          appearance={appearance}
          onAuthenticated={() => session.refetch()}
        />
      </Suspense>
    );
  const c = needsReport ? report.data?.coverage : undefined;
  const current = navigation.find((item) => item.id === tab) || navigation[0];
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <aside className="sidebar">
        <a className="brand" href="/">
          <span className="brand-mark">
            <AudioLines size={24} />
          </span>
          <span>
            Music <span className="accent">Stats</span>
          </span>
        </a>
        <div className="sidebar-caption">YOUR LISTENING LIBRARY</div>
        <nav aria-label="Main navigation" data-menu-open={menuOpen}>
          {['Library', 'Discover', 'Archive'].map((group) => (
            <div className="nav-group" key={group}>
              <span className="nav-group-label">{group}</span>
              {navigation
                .filter((item) => item.group === group)
                .map((n) => (
                  <button
                    className={`${tab === n.id ? 'active ' : ''}${n.mobile ? 'nav-primary' : 'nav-secondary'}`}
                    aria-current={tab === n.id ? 'page' : undefined}
                    key={n.id}
                    onClick={() => navigate(n.id)}
                  >
                    <n.icon size={19} aria-hidden="true" />
                    <span>{n.label}</span>
                  </button>
                ))}
            </div>
          ))}
          <button
            ref={moreButton}
            className={`mobile-more ${!current.mobile ? 'active' : ''}`}
            aria-expanded={menuOpen}
            aria-label="More sections"
            onClick={() => setMenuOpen((value) => !value)}
          >
            <Ellipsis size={20} aria-hidden="true" />
            <span>{menuOpen ? 'Close' : 'More'}</span>
          </button>
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-note">
            <span className="eyebrow">MADE FROM YOUR HISTORY</span>
            <h3>A little perspective.</h3>
            <p>See what stays with you and what changes along the way.</p>
            <button className="text-button" onClick={() => navigate('stories')}>
              Open listening stories <ChevronRight size={14} />
            </button>
          </div>
          <div className="local-status">
            <span className="status-dot" /> Your archive, on your server
          </div>
        </div>
      </aside>
      <main className="main" id="main-content" data-section={tab} tabIndex={-1}>
        <div className="topbar">
          <div className="breadcrumb">
            <span>Music Stats</span>
            <ChevronRight size={14} aria-hidden="true" />
            <strong>
              {navigation.find((item) => item.id === tab)?.label || 'Overview'}
            </strong>
          </div>
          <div className="topbar-actions">
            <span className="personal-badge">
              <span className="status-dot" /> Personal archive
            </span>
            <ThemeToggle {...appearance} />
            {session.data.password_required && (
              <button
                className="sign-out-button"
                aria-label="Sign out"
                onClick={() => {
                  void api('/api/session', { method: 'DELETE' }).then(() => {
                    client.clear();
                    void session.refetch();
                  });
                }}
              >
                <LogOut size={16} aria-hidden="true" /> <span>Sign out</span>
              </button>
            )}
          </div>
        </div>
        <header className="page-heading">
          <span className="page-edition" aria-hidden="true">
            {String(navigation.indexOf(current) + 1).padStart(2, '0')} / 08
          </span>
          <div>
            <span className="eyebrow">{current.group.toUpperCase()}</span>
            <h1>{current.label}</h1>
            <p>{current.description}</p>
          </div>
          {tab === 'overview' && (
            <button
              className="heading-action"
              onClick={() => navigate('stories')}
            >
              <Clapperboard size={16} /> Open stories <ChevronRight size={16} />
            </button>
          )}
        </header>
        {tab !== 'data' && (
          <>
            <button
              className="visual-filter-toggle"
              aria-expanded={filtersExpanded}
              aria-controls="listening-filters"
              onClick={() => setFiltersExpanded((value) => !value)}
            >
              <span>
                Period & filters{' '}
                <b>
                  {filters.range === 'all'
                    ? 'All history'
                    : filters.range === '28d'
                      ? '28 days'
                      : filters.range === '6m'
                        ? '6 months'
                        : 'Custom dates'}
                </b>
              </span>
              <span>{filtersExpanded ? '−' : '+'}</span>
            </button>
            <div
              id="listening-filters"
              className="visual-filters"
              data-expanded={filtersExpanded}
            >
              <FilterBar
                filters={filters}
                defaultTimezone={defaults.timezone}
                update={update}
              />
            </div>
            {c && (
              <div className="coverage-banner">
                <span className="status-dot" />
                <div>
                  {c.last ? (
                    <>
                      Archive records span{' '}
                      <strong>{c.first?.slice(0, 10)}</strong> to{' '}
                      <strong>{c.last.slice(0, 10)}</strong> (UTC).{' '}
                      {report.data?.period.from && (
                        <>
                          Selected window: {report.data.period.from} through{' '}
                          {report.data.period.to}.{' '}
                        </>
                      )}
                      Coverage may contain gaps.
                    </>
                  ) : (
                    'Your archive is empty. Import history to get started.'
                  )}
                  {c.review > 0 && (
                    <>
                      {' '}
                      {c.review} ambiguous records are excluded pending
                      reconciliation.
                    </>
                  )}
                </div>
                <button onClick={() => navigate('data')}>
                  {c.last ? 'Manage data' : 'Import history'}
                </button>
              </div>
            )}
            {!customValid && (
              <p role="alert" className="notice">
                Choose a valid start and end date.
              </p>
            )}
            <QueryFeedback
              query={report}
              recoveryLabel={
                recoveringReport
                  ? 'The report is taking longer than expected. Retrying the same selection…'
                  : undefined
              }
              enabled={customValid && needsReport}
              layout={
                tab === 'stories'
                  ? 'story'
                  : tab === 'activity' || tab === 'rankings'
                    ? 'table'
                    : 'dashboard'
              }
            />
            {customValid && tab === 'stories' && (
              <Suspense
                fallback={
                  <AnalyticsSkeleton
                    label="Loading your music stories…"
                    layout="story"
                  />
                }
              >
                <ListeningStories active query={query} />
              </Suspense>
            )}
            {customValid && tab === 'activity' && (
              <Suspense
                fallback={
                  <AnalyticsSkeleton layout="table" label="Loading activity…" />
                }
              >
                <Activity
                  key={query}
                  query={query}
                  timezone={filters.timezone}
                />
              </Suspense>
            )}
            {needsReport &&
              report.data &&
              customValid &&
              (tab === 'explore' ? (
                <Suspense
                  fallback={<AnalyticsSkeleton label="Loading exploration…" />}
                >
                  <Explore report={report.data} query={query} />
                </Suspense>
              ) : report.data.summary.events === 0 ? (
                <section className="panel empty">
                  <h2>No listening events in this selection</h2>
                  <p>
                    Choose all recorded history, end the window on your latest
                    recorded day, or import a newer export.
                  </p>
                  <button onClick={() => navigate('data')}>
                    Open your data
                  </button>
                </section>
              ) : tab === 'overview' ? (
                <Suspense
                  fallback={
                    <AnalyticsSkeleton
                      label="Loading charts…"
                      layout="dashboard"
                    />
                  }
                >
                  <Overview
                    key={query}
                    report={report.data}
                    navigate={navigate}
                  />
                </Suspense>
              ) : tab === 'on-repeat' ? (
                <Suspense
                  fallback={
                    <AnalyticsSkeleton label="Loading your recap cards…" />
                  }
                >
                  <OnRepeat key={query} report={report.data} />
                </Suspense>
              ) : tab === 'insights' && 'insights' in report.data ? (
                <Suspense
                  fallback={
                    <AnalyticsSkeleton
                      label="Loading insights…"
                      layout="dashboard"
                    />
                  }
                >
                  <Insights key={query} report={report.data} query={query} />
                </Suspense>
              ) : tab === 'rankings' ? (
                <Suspense
                  fallback={
                    <AnalyticsSkeleton
                      layout="table"
                      label="Loading rankings…"
                    />
                  }
                >
                  <Rankings
                    key={rankingKind}
                    report={report.data}
                    query={query}
                    initialKind={rankingKind}
                    onKindChange={(kind) => {
                      const url = new URL(window.location.href);
                      url.searchParams.set('kind', kind);
                      history.replaceState(null, '', url);
                    }}
                  />
                </Suspense>
              ) : null)}
          </>
        )}
        {freshness.isError && (
          <p className="query-error" role="alert">
            Could not verify whether your listening data is up to date.{' '}
            <button onClick={() => void freshness.refetch()}>
              Check for updates
            </button>
          </p>
        )}
        {tab === 'data' && (
          <Suspense
            fallback={<AnalyticsSkeleton label="Loading archive tools…" />}
          >
            <Archive />
          </Suspense>
        )}
        <footer>
          Listening time uses measured source durations. Unknown values stay
          unknown. <span>Music Stats · Your personal listening library</span>
        </footer>
      </main>
    </div>
  );
}
