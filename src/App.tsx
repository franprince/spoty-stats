import { lazy, Suspense, useState } from 'react';
import type { FormEvent } from 'react';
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
  SlidersHorizontal,
  ArrowUpRight,
  Fingerprint,
} from 'lucide-react';
import { api } from './api';
import type { Filters, Report } from './shared/types';
import { Rankings } from './components/Rankings';
import { Activity } from './components/Activity';
import { Archive } from './components/Archive';
import { ThemeToggle } from './components/ThemeToggle';
import { useTheme } from './theme';
import type { SessionStatus } from './shared/auth';
import {
  passkeyBrowserIssue,
  passkeyError,
  signInWithPasskey,
} from './passkeys';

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
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);
  const [tab, setTab] = useState(
    new URLSearchParams(window.location.search).get('tab') || 'overview',
  );
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const query = new URLSearchParams(
    Object.entries(filters).map(([key, value]) => [key, String(value)]),
  ).toString();
  const customValid =
    filters.range !== 'custom' ||
    (!!filters.from && !!filters.to && filters.from <= filters.to);
  const report = useQuery({
    queryKey: ['report', query],
    queryFn: () => api<Report>('/api/report?' + query),
    enabled: !!session.data?.authenticated && customValid,
    refetchInterval: 60000,
  });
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
  async function login(e: FormEvent) {
    e.preventDefault();
    setLoggingIn(true);
    setLoginError('');
    try {
      await api('/api/session', {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
      setPassword('');
      await session.refetch();
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : 'Sign-in failed.');
    } finally {
      setLoggingIn(false);
    }
  }
  async function passkeyLogin() {
    setLoggingIn(true);
    setLoginError('');
    try {
      await signInWithPasskey();
      setPassword('');
      await session.refetch();
    } catch (error) {
      setLoginError(passkeyError(error));
    } finally {
      setLoggingIn(false);
    }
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
      <main className="login">
        <ThemeToggle {...appearance} />
        <span className="brand-mark">
          <AudioLines size={28} />
        </span>
        <span className="eyebrow">SPOTY STATS</span>
        <h1>
          Your listening,
          <br />
          remembered.
        </h1>
        <p>
          A home for every era of you. Sign in to your personal listening
          archive.
        </p>
        <form onSubmit={(e) => void login(e)}>
          {session.data?.passkeys?.available && (
            <>
              <button
                type="button"
                className="passkey-login"
                disabled={
                  loggingIn || !!passkeyBrowserIssue(session.data.passkeys)
                }
                onClick={() => void passkeyLogin()}
              >
                <Fingerprint size={20} aria-hidden="true" /> Sign in with a
                passkey
              </button>
              {passkeyBrowserIssue(session.data.passkeys) ? (
                <p className="muted">
                  {passkeyBrowserIssue(session.data.passkeys)}
                </p>
              ) : (
                <span className="login-divider">
                  or use your archive password
                </span>
              )}
            </>
          )}
          <label>
            Archive password
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              disabled={loggingIn}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <button className="primary" disabled={loggingIn}>
            {loggingIn ? 'Signing in…' : 'Open archive'}
          </button>
          {loginError && (
            <p role="alert" className="error">
              {loginError}
            </p>
          )}
        </form>
      </main>
    );
  const navigation = [
    { id: 'overview', label: 'Overview', icon: ChartNoAxesCombined },
    { id: 'insights', label: 'Insights', icon: Sparkles },
    { id: 'rankings', label: 'Rankings', icon: Library },
    { id: 'activity', label: 'Activity', icon: History },
    { id: 'data', label: 'Your data', icon: Database },
  ];
  const c = report.data?.coverage;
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
            <button
              className="text-button"
              onClick={() => navigate('insights')}
            >
              Find your patterns <ArrowUpRight size={14} />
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
                  : tab === 'insights'
                    ? 'The patterns that make it yours'
                    : tab === 'rankings'
                      ? 'The music you return to'
                      : 'Your listening, in perspective'}
            </h1>
            <p>
              {tab === 'data'
                ? 'A little housekeeping for the music you keep.'
                : tab === 'insights'
                  ? 'The little habits that tell your bigger listening story.'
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
              onClick={() => navigate('insights')}
            >
              <Sparkles size={16} /> Explore insights <ArrowUpRight size={16} />
            </button>
          )}
        </header>
        {tab !== 'data' && (
          <>
            <div className="filters">
              <div className="filter-caption">
                <SlidersHorizontal size={16} aria-hidden="true" />
                <span>Your view</span>
              </div>
              <label>
                Period
                <select
                  aria-label="Period"
                  value={filters.range}
                  onChange={(e) =>
                    update('range', e.target.value as Filters['range'])
                  }
                >
                  <option value="all">All recorded history</option>
                  <option value="28d">28 days</option>
                  <option value="6m">6 months</option>
                  <option value="custom">Custom dates</option>
                </select>
              </label>
              {filters.range !== 'all' && filters.range !== 'custom' && (
                <label>
                  Window ends
                  <select
                    aria-label="Window ends"
                    value={filters.anchor}
                    onChange={(e) =>
                      update('anchor', e.target.value as Filters['anchor'])
                    }
                  >
                    <option value="latest">Latest recorded day</option>
                    <option value="today">Today</option>
                  </select>
                </label>
              )}
              {filters.range === 'custom' && (
                <>
                  <label>
                    From
                    <input
                      type="date"
                      value={filters.from}
                      onChange={(e) => update('from', e.target.value)}
                    />
                  </label>
                  <label>
                    Through
                    <input
                      type="date"
                      value={filters.to}
                      onChange={(e) => update('to', e.target.value)}
                    />
                  </label>
                </>
              )}
              <label>
                Content
                <select
                  aria-label="Content"
                  value={filters.content}
                  onChange={(e) =>
                    update('content', e.target.value as Filters['content'])
                  }
                >
                  <option value="music">Music</option>
                  <option value="podcast">Podcasts</option>
                  <option value="audiobook">Audiobooks</option>
                  <option value="all">All content</option>
                  <option value="unknown">Unidentified</option>
                </select>
              </label>
              <label>
                Count
                <select
                  aria-label="Count"
                  value={filters.minimum_ms}
                  onChange={(e) => update('minimum_ms', Number(e.target.value))}
                >
                  <option value={0}>Every event</option>
                  <option value={30000}>Measured listens ≥30s</option>
                </select>
              </label>
              <label>
                Timezone
                <select
                  aria-label="Timezone"
                  value={filters.timezone}
                  onChange={(e) => update('timezone', e.target.value)}
                >
                  {[
                    ...new Set([
                      'UTC',
                      defaults.timezone,
                      ...Intl.supportedValuesOf('timeZone'),
                    ]),
                  ].map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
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
            {report.error && (
              <p role="alert" className="error">
                {report.error.message}{' '}
                <button onClick={() => void report.refetch()}>Try again</button>
              </p>
            )}
            {report.isPending && customValid && (
              <div className="empty">Calculating your local statistics…</div>
            )}
            {report.data &&
              customValid &&
              (report.data.summary.events === 0 ? (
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
                <Suspense fallback={<p className="empty">Loading charts…</p>}>
                  <Overview report={report.data} navigate={navigate} />
                </Suspense>
              ) : tab === 'insights' ? (
                <Suspense fallback={<p className="empty">Loading insights…</p>}>
                  <Insights key={query} report={report.data} query={query} />
                </Suspense>
              ) : tab === 'rankings' ? (
                <Rankings report={report.data} query={query} />
              ) : (
                <Activity
                  key={query}
                  query={query}
                  timezone={filters.timezone}
                />
              ))}
          </>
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
