import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { AnalyticsSkeleton, QueryFeedback } from './components/QueryFeedback';
import { refreshDependentAnalytics } from './analytics-queries';
import { useAnalyticsFreshness } from './analytics-freshness';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AudioLines,
  ChartNoAxesCombined,
  History,
  Library,
  Database,
  LogOut,
  Sparkles,
  ChevronRight,
  Headphones,
  ArrowUpRight,
  Compass,
  Clapperboard,
  PanelsTopLeft,
} from 'lucide-react';
import { api, ApiError } from './api';
import type { DashboardReport, Filters, Report } from './shared/types';
import { Rankings } from './components/Rankings';
import { Activity } from './components/Activity';
import { Archive } from './components/Archive';
import { ThemeToggle } from './components/ThemeToggle';
import { FilterBar } from './components/FilterBar';
import { SignIn } from './components/SignIn';
import { useTheme } from './theme';
import type { SessionStatus } from './shared/auth';
import './components/visual-shell.css';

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
  const [tab, setTab] = useState(
    new URLSearchParams(window.location.search).get('tab') || 'overview',
  );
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
  function navigate(next: string) {
    setTab(next);
    history.replaceState(null, '', '?tab=' + next);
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
      <SignIn
        session={session.data}
        appearance={appearance}
        onAuthenticated={() => session.refetch()}
      />
    );
  const navigation = [
    { id: 'overview', label: 'Overview', icon: ChartNoAxesCombined },
    { id: 'on-repeat', label: 'On repeat', icon: PanelsTopLeft },
    { id: 'stories', label: 'Listening stories', icon: Clapperboard },
    { id: 'insights', label: 'Insights', icon: Sparkles },
    { id: 'explore', label: 'Explore', icon: Compass },
    { id: 'rankings', label: 'Rankings', icon: Library },
    { id: 'activity', label: 'Activity', icon: History },
    { id: 'data', label: 'Your data', icon: Database },
  ];
  const c = needsReport ? report.data?.coverage : undefined;
  const visualPage =
    tab === 'overview' || tab === 'stories' || tab === 'on-repeat';
  return (
    <div className={'app-shell' + (visualPage ? ' visual-page' : '')}>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <aside className="sidebar">
        <a className="brand" href="/">
          <span className="brand-mark">
            <AudioLines size={24} />
          </span>
          <span>
            spoty<span className="accent">stats</span>
          </span>
        </a>
        <div className="sidebar-caption">YOUR LISTENING SPACE</div>
        <nav aria-label="Main navigation">
          {navigation.map((n) => (
            <button
              className={tab === n.id ? 'active' : ''}
              aria-current={tab === n.id ? 'page' : undefined}
              key={n.id}
              onClick={() => navigate(n.id)}
            >
              <n.icon size={19} />
              {n.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-note">
            <Headphones size={22} aria-hidden="true" />
            <h3>Every era of you.</h3>
            <p>Your old favorites and next obsessions, all in one place.</p>
            <button className="text-button" onClick={() => navigate('stories')}>
              Watch your story <ArrowUpRight size={14} />
            </button>
          </div>
          <div className="local-status">
            <span className="status-dot" /> Your archive, on your server
          </div>
          {session.data.password_required && (
            <button
              onClick={() => {
                void api('/api/session', { method: 'DELETE' }).then(() => {
                  client.clear();
                  void session.refetch();
                });
              }}
            >
              <LogOut size={16} /> Sign out
            </button>
          )}
        </div>
      </aside>
      <main className="main" id="main-content" tabIndex={-1}>
        <div className="topbar">
          <div className="breadcrumb">
            <span>Your library</span>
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
          </div>
        </div>
        <header className="page-heading">
          <div>
            <span className="eyebrow">
              {tab === 'overview'
                ? 'A LITTLE NOSTALGIA. A LITTLE DISCOVERY.'
                : 'YOUR MUSIC, A LITTLE CLOSER'}
            </span>
            <h1>
              {tab === 'data'
                ? 'Your listening archive'
                : tab === 'activity'
                  ? 'Every recorded moment'
                  : tab === 'stories'
                    ? 'Your music in motion'
                    : tab === 'on-repeat'
                      ? 'Your music, collected'
                      : tab === 'insights'
                        ? 'The patterns that make it yours'
                        : tab === 'explore'
                          ? 'Explore your listening history'
                          : tab === 'rankings'
                            ? 'The music you return to'
                            : 'Your listening, in perspective'}
            </h1>
            <p>
              {tab === 'data'
                ? 'A little housekeeping for the music you keep.'
                : tab === 'stories'
                  ? 'The artists, albums and turning points that shaped your soundtrack.'
                  : tab === 'on-repeat'
                    ? 'Your top artists, songs and albums, plus the favorites from each week.'
                    : tab === 'insights'
                      ? 'The little habits that tell your bigger listening story.'
                      : tab === 'explore'
                        ? 'Compare eras, revisit favorites, and give your history a name.'
                        : tab === 'rankings'
                          ? 'Old favorites, new obsessions, and everything in between.'
                          : tab === 'activity'
                            ? 'Follow the trail, one recorded moment at a time.'
                            : 'A space for your favorites, your phases, and everything you discover.'}
            </p>
          </div>
          {tab === 'overview' && (
            <button
              className="heading-action"
              onClick={() => navigate('stories')}
            >
              <Clapperboard size={16} /> Watch your story{' '}
              <ArrowUpRight size={16} />
            </button>
          )}
        </header>
        {tab !== 'data' && (
          <>
            {visualPage && (
              <button
                className="visual-filter-toggle"
                aria-expanded={filtersExpanded}
                aria-controls="listening-filters"
                onClick={() => setFiltersExpanded((value) => !value)}
              >
                <span>Period & filters</span>
                <span>{filtersExpanded ? '−' : '+'}</span>
              </button>
            )}
            <div
              id="listening-filters"
              className={visualPage ? 'visual-filters' : undefined}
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
              <Activity key={query} query={query} timezone={filters.timezone} />
            )}
            {needsReport &&
              report.data &&
              customValid &&
              (tab === 'explore' ? (
                <Suspense
                  fallback={<AnalyticsSkeleton label="Loading exploration…" />}
                >
                  <Explore
                    report={report.data}
                    query={query}
                    initialSection="stories"
                  />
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
                <Rankings report={report.data} query={query} />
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
        {tab === 'data' && <Archive />}
        <footer>
          Listening time uses measured source durations. Unknown values stay
          unknown. <span>Spoty Stats · self-hosted</span>
        </footer>
      </main>
    </div>
  );
}
