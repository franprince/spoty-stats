import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { YourData } from '../../src/components/YourData';
import { ScheduledBackups } from '../../src/components/archive/ScheduledBackups';
import { listenToApi } from '../../src/api';
import {
  disabledBackupStatus,
  type BackupStatus,
} from '../../src/shared/backups';
import { json, renderWithQuery } from './fixtures/query-harness';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const file = 'music-stats-backup-20261118T031500Z-rev1234.json.gz';
const enabled: BackupStatus = {
  enabled: true,
  directory: '/app/data/backups',
  interval_hours: 24,
  keep: 7,
  running: false,
  last_success: {
    at: '2026-11-18T03:15:00.000Z',
    revision: 1234,
    observations: 56789,
    bytes: 3 * 1024 * 1024,
    file,
  },
  last_error: null,
  files: { count: 3, bytes: 5 * 1024 * 1024 + 512 * 1024 },
  next_due_at: '2026-11-19T03:15:00.000Z',
  changed_since_last: true,
};
function mount(handler: (url: string, init?: RequestInit) => Response) {
  const fetcher = vi.fn(async (url: string, init?: RequestInit) =>
    handler(url, init),
  );
  vi.stubGlobal('fetch', fetcher);
  renderWithQuery(<ScheduledBackups />);
  return fetcher;
}
const number = (value: number) => new Intl.NumberFormat().format(value);

it('shows the schedule, the last backup, the folder contents and the next run', async () => {
  const fetcher = mount(() => json(enabled));
  expect(screen.getByRole('status')).toHaveTextContent(
    'Loading backup status…',
  );
  expect(
    await screen.findByText(
      /every 24 hours when something has changed, and keeps the newest 7\./,
    ),
  ).toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledWith('/api/backups', expect.anything());
  expect(
    screen.getByRole('region', { name: 'Scheduled backups' }),
  ).toBeInTheDocument();
  expect(screen.getByText('/app/data/backups')).toBeInTheDocument();
  expect(screen.getByText(/^Last backup:/)).toHaveTextContent(
    `${new Date(enabled.last_success!.at).toLocaleString()} · archive revision ${number(1234)} · ${number(56789)} observations · 3 MiB`,
  );
  expect(screen.getByText(file)).toBeInTheDocument();
  expect(screen.getByText(/^In the folder:/)).toHaveTextContent(
    `3 backup files · ${new Intl.NumberFormat().format(5.5)} MiB`,
  );
  expect(screen.getByText(/^Next backup:/)).toHaveTextContent(
    `${new Date(enabled.next_due_at!).toLocaleString()} or shortly after`,
  );
  expect(screen.getByRole('button', { name: 'Back up now' })).toBeEnabled();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('says when it is waiting for a change, when nothing was written yet, and reports a problem', async () => {
  mount(() =>
    json({
      ...enabled,
      interval_hours: 1,
      last_success: null,
      files: null,
      changed_since_last: null,
      last_error: {
        at: '2026-11-18T04:00:00.000Z',
        message: 'ENOSPC: no space left on device',
      },
    } satisfies BackupStatus),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    `Backup problem (${new Date('2026-11-18T04:00:00.000Z').toLocaleString()}): ENOSPC: no space left on device`,
  );
  expect(screen.getByText(/every hour when something/)).toBeInTheDocument();
  expect(screen.getByText(/^Last backup:/)).toHaveTextContent(
    'Last backup: none written yet',
  );
  expect(screen.queryByText(/^Latest file:/)).not.toBeInTheDocument();
  expect(screen.getByText(/^In the folder:/)).toHaveTextContent(
    'unknown (the folder could not be read)',
  );
  cleanup();

  mount(() => json({ ...enabled, changed_since_last: false }));
  expect(await screen.findByText(/^Next backup:/)).toHaveTextContent(
    `when the archive next changes, not before ${new Date(enabled.next_due_at!).toLocaleString()}`,
  );
});

it('collapses BACKUP_DIR setup instructions inside a closed disclosure when off', async () => {
  const user = userEvent.setup();
  mount(() => json(disabledBackupStatus));
  expect(
    await screen.findByText(/Scheduled backups are off\./),
  ).toBeInTheDocument();
  const summary = screen.getByText('Server setup instructions');
  const disclosure = summary.closest('details');
  expect(disclosure).not.toHaveAttribute('open');
  await user.click(summary);
  expect(disclosure).toHaveAttribute('open');
  expect(screen.getByText('BACKUP_DIR')).toBeInTheDocument();
  expect(screen.getByText('BACKUP_INTERVAL_HOURS')).toBeInTheDocument();
  expect(screen.getByText('BACKUP_KEEP')).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Back up now' }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('reports a status that cannot be loaded and recovers on Try again', async () => {
  const user = userEvent.setup();
  let failing = true;
  mount(() =>
    failing ? json({ error: 'Archive is unavailable.' }, 500) : json(enabled),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    "Couldn't load the backup status.Archive is unavailable.",
  );
  expect(
    screen.queryByRole('button', { name: 'Back up now' }),
  ).not.toBeInTheDocument();
  failing = false;
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(
    await screen.findByRole('button', { name: 'Back up now' }),
  ).toBeEnabled();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('Back up now starts one run, follows it, and reports the written file', async () => {
  const user = userEvent.setup();
  const next = 'music-stats-backup-20261118T120000Z-rev1240.json.gz';
  let state: BackupStatus = enabled;
  const mutations = vi.fn();
  const stop = listenToApi((event) => {
    if (event.type === 'mutation') mutations();
  });
  const fetcher = mount((url, init) => {
    if (url === '/api/backups/run') {
      expect(init?.method).toBe('POST');
      state = { ...enabled, running: true };
      return json(state, 202);
    }
    return json(state);
  });
  const button = await screen.findByRole('button', { name: 'Back up now' });
  await user.click(button);
  expect(await screen.findByRole('status')).toHaveTextContent('Backing up…');
  expect(button).toBeDisabled();
  // Disabled while running: a second click cannot start another run.
  await user.click(button);
  expect(
    fetcher.mock.calls.filter(([url]) => url === '/api/backups/run'),
  ).toHaveLength(1);

  state = {
    ...enabled,
    last_success: { ...enabled.last_success!, revision: 1240, file: next },
    files: { count: 4, bytes: 8 * 1024 * 1024 },
    changed_since_last: false,
  };
  // The panel polls while a backup runs.
  await waitFor(
    () =>
      expect(screen.getByRole('status')).toHaveTextContent(
        `Backup written: ${next}`,
      ),
    { timeout: 6000 },
  );
  expect(button).toBeEnabled();
  expect(screen.getByText(/^In the folder:/)).toHaveTextContent(
    '4 backup files · 8 MiB',
  );
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  // A backup does not change the archive, so statistics are not invalidated.
  expect(mutations).not.toHaveBeenCalled();
  stop();
}, 10000);

it('shows why a run could not start', async () => {
  const user = userEvent.setup();
  mount((url) =>
    url === '/api/backups/run'
      ? json(
          {
            error:
              'History import is running. Retry this change after it finishes.',
          },
          409,
        )
      : json(enabled),
  );
  await user.click(await screen.findByRole('button', { name: 'Back up now' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'History import is running. Retry this change after it finishes.',
  );
  expect(screen.getByRole('button', { name: 'Back up now' })).toBeEnabled();
  expect(screen.queryByText(/^Backup written/)).not.toBeInTheDocument();
});

it('lives in Your data → Import & backup only', async () => {
  const fetcher = vi.fn(async (url: string) =>
    json(
      url === '/api/backups'
        ? enabled
        : url === '/api/import-jobs'
          ? { jobs: [] }
          : url.startsWith('/api/imports')
            ? { total: 0, imports: [] }
            : {},
    ),
  );
  vi.stubGlobal('fetch', fetcher);
  const mountSection = (section: 'import' | 'library') =>
    renderWithQuery(<YourData section={section} query="" timezone="UTC" />);
  mountSection('import');
  expect(
    await screen.findByRole('heading', { name: 'Scheduled backups' }),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole('button', { name: 'Back up now' }),
  ).toBeInTheDocument();
  cleanup();
  fetcher.mockClear();
  mountSection('library');
  expect(
    await screen.findByRole('heading', { name: 'Library management' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'Scheduled backups' }),
  ).not.toBeInTheDocument();
  expect(fetcher.mock.calls.some(([url]) => url === '/api/backups')).toBe(
    false,
  );
});

it('says a one-observation backup in the singular', async () => {
  mount(() =>
    json({
      ...enabled,
      last_success: { ...enabled.last_success!, observations: 1 },
    }),
  );
  expect(await screen.findByText(/^Last backup:/)).toHaveTextContent(
    `${new Date(enabled.last_success!.at).toLocaleString()} · archive revision ${number(1234)} · 1 observation · 3 MiB`,
  );
});

it('propagates session expiration when Back up now returns 401', async () => {
  const user = userEvent.setup();
  const events: string[] = [];
  const stop = listenToApi((event) => {
    events.push(event.type);
  });
  mount((url) =>
    url === '/api/backups/run'
      ? json({ error: 'Sign in to your archive.' }, 401)
      : json(enabled),
  );
  await user.click(await screen.findByRole('button', { name: 'Back up now' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Sign in to your archive.',
  );
  expect(events).toContain('session-lost');
  expect(events).not.toContain('mutation');
  stop();
});

it('stays idle without polling /api/backups when disabled or not running', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const disabledFetcher = mount(() => json(disabledBackupStatus));
  expect(
    await screen.findByText(/Scheduled backups are off\./),
  ).toBeInTheDocument();
  expect(disabledFetcher).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(90_000);
  expect(disabledFetcher).toHaveBeenCalledTimes(1);
  cleanup();

  const idleFetcher = mount(() => json(enabled));
  expect(
    await screen.findByRole('button', { name: 'Back up now' }),
  ).toBeEnabled();
  expect(idleFetcher).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(90_000);
  expect(idleFetcher).toHaveBeenCalledTimes(1);
});

it('polls /api/backups every 2 seconds while running and stops when idle', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let calls = 0;
  const fetcher = mount(() => {
    calls += 1;
    return json({ ...enabled, running: calls === 1 });
  });
  expect(await screen.findByText('Backing up…')).toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(2_100);
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  expect(screen.getByRole('button', { name: 'Back up now' })).toBeEnabled();

  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
