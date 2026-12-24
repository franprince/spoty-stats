import { afterEach, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { EraName } from '../../src/components/listening-stories/EraName';
import type { ParsedChapter } from '../../src/shared/chapters';
import { createQueryClient, renderWithQuery } from './fixtures/query-harness';

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderEraName(props: {
  month: string;
  endMonth?: string;
  initial: string;
  chapter?: ParsedChapter | null;
}) {
  const client = createQueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  const invalidateSpy = vi.spyOn(client, 'invalidateQueries');
  const view = renderWithQuery(<EraName {...props} />, client);
  return { ...view, invalidateSpy };
}

it('saves a trimmed era name as a chapter via POST /api/chapters, shows saved status, and invalidates queries', async () => {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(
      JSON.stringify({
        id: '00000000-0000-4000-8000-000000000001',
        title: 'Spring discoveries',
        note: '',
        from_day: '2025-03-01',
        to_day: '2025-05-31',
        created_at: '2025-03-10T00:00:00.000Z',
        updated_at: '2025-03-10T00:00:00.000Z',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ),
  );
  vi.stubGlobal('fetch', fetchMock);

  const user = userEvent.setup();
  const { invalidateSpy } = renderEraName({
    month: '2025-03',
    endMonth: '2025-05',
    initial: '',
  });

  const input = screen.getByLabelText('Your name for this observed era');
  const button = screen.getByRole('button', { name: 'Save era name' });
  expect(button).toBeDisabled();

  await user.type(input, '  Spring discoveries  ');
  expect(button).toBeEnabled();
  expect(button).toHaveTextContent('Save era name');

  await user.click(button);

  expect(await screen.findByRole('status')).toHaveTextContent(
    'Era name saved.',
  );
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe('/api/chapters');
  expect(init.method).toBe('POST');
  expect(JSON.parse(init.body)).toEqual({
    title: 'Spring discoveries',
    note: '',
    from_day: '2025-03-01',
    to_day: '2025-05-31',
  });
  expect(invalidateSpy).toHaveBeenCalledWith({
    queryKey: ['chapters'],
  });
  expect(invalidateSpy).toHaveBeenCalledWith({
    queryKey: ['listening-stories'],
  });
  expect(invalidateSpy).toHaveBeenCalledWith({
    queryKey: ['era-names'],
  });
});

it('updates and removes an existing chapter via /api/chapters while preserving its note and dates', async () => {
  const existingChapter: ParsedChapter = {
    id: '00000000-0000-4000-8000-000000000002',
    title: 'Spring discoveries',
    note: 'Kept liner note',
    from_day: '2025-03-01',
    to_day: '2025-04-30',
  };
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ...existingChapter,
          title: 'Late spring',
          created_at: '2025-03-10T00:00:00.000Z',
          updated_at: '2025-03-11T00:00:00.000Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ deleted: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  vi.stubGlobal('fetch', fetchMock);

  const user = userEvent.setup();
  const { invalidateSpy } = renderEraName({
    month: '2025-03',
    endMonth: '2025-04',
    initial: existingChapter.title,
    chapter: existingChapter,
  });

  const input = screen.getByLabelText('Your name for this observed era');
  await user.clear(input);
  await user.type(input, 'Late spring');
  await user.click(screen.getByRole('button', { name: 'Save era name' }));

  expect(await screen.findByRole('status')).toHaveTextContent(
    'Era name saved.',
  );
  const [postUrl, postInit] = fetchMock.mock.calls[0];
  expect(postUrl).toBe('/api/chapters');
  expect(postInit.method).toBe('POST');
  expect(JSON.parse(postInit.body)).toEqual({
    id: existingChapter.id,
    title: 'Late spring',
    note: 'Kept liner note',
    from_day: '2025-03-01',
    to_day: '2025-04-30',
  });

  await user.clear(input);
  await user.click(screen.getByRole('button', { name: 'Remove era name' }));

  expect(await screen.findByRole('status')).toHaveTextContent(
    'Era name removed.',
  );
  const [deleteUrl, deleteInit] = fetchMock.mock.calls[1];
  expect(deleteUrl).toBe('/api/chapters');
  expect(deleteInit.method).toBe('DELETE');
  expect(JSON.parse(deleteInit.body)).toEqual({ id: existingChapter.id });
  expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['chapters'] });
});

it('switches to Remove era name when clearing a legacy-only saved era, sends DELETE to /api/listening-era-names, and shows removed status', async () => {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(JSON.stringify({ deleted: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  vi.stubGlobal('fetch', fetchMock);

  const user = userEvent.setup();
  const { invalidateSpy } = renderEraName({
    month: '2025-03',
    initial: 'Spring discoveries',
  });

  const input = screen.getByLabelText('Your name for this observed era');
  expect(screen.getByRole('button', { name: 'Save era name' })).toBeEnabled();

  await user.clear(input);
  await user.type(input, '   ');

  const removeButton = screen.getByRole('button', { name: 'Remove era name' });
  expect(removeButton).toBeEnabled();

  await user.click(removeButton);

  expect(await screen.findByRole('status')).toHaveTextContent(
    'Era name removed.',
  );
  expect(input).toHaveValue('');
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe('/api/listening-era-names');
  expect(init.method).toBe('DELETE');
  expect(JSON.parse(init.body)).toMatchObject({ month: '2025-03' });
  expect(invalidateSpy).toHaveBeenCalledWith({
    queryKey: ['chapters'],
  });
  expect(invalidateSpy).toHaveBeenCalledWith({
    queryKey: ['listening-stories'],
  });
  expect(invalidateSpy).toHaveBeenCalledWith({
    queryKey: ['era-names'],
  });
});

it('resets stale success and error banners as soon as the input is edited', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'Could not save era name.' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: '00000000-0000-4000-8000-000000000003',
          title: 'Autumn folk',
          note: '',
          from_day: '2025-03-01',
          to_day: '2025-03-31',
          created_at: '2025-03-10T00:00:00.000Z',
          updated_at: '2025-03-10T00:00:00.000Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
  vi.stubGlobal('fetch', fetchMock);

  const user = userEvent.setup();
  renderEraName({ month: '2025-03', initial: '' });

  const input = screen.getByLabelText('Your name for this observed era');
  await user.type(input, 'Autumn');
  await user.click(screen.getByRole('button', { name: 'Save era name' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not save era name.',
  );

  await user.type(input, ' folk');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Save era name' }));
  expect(await screen.findByRole('status')).toHaveTextContent(
    'Era name saved.',
  );

  await user.type(input, '!');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('blocks empty and whitespace-only submissions on unnamed eras including Enter key', async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);

  const user = userEvent.setup();
  renderEraName({ month: '2025-03', initial: '' });

  const input = screen.getByLabelText('Your name for this observed era');
  const button = screen.getByRole('button', { name: 'Save era name' });
  expect(button).toBeDisabled();

  await user.type(input, '{Enter}');
  expect(fetchMock).not.toHaveBeenCalled();

  await user.type(input, '   {Enter}');
  expect(button).toBeDisabled();
  expect(button).toHaveTextContent('Save era name');
  expect(fetchMock).not.toHaveBeenCalled();
});

it('creates a new chapter instead of mutating or deleting a broader non-matching chapter', async () => {
  const broaderChapter: ParsedChapter = {
    id: '00000000-0000-4000-8000-000000000050',
    title: 'Multi-year chapter',
    note: 'Do not overwrite or delete',
    from_day: '2023-01-01',
    to_day: '2026-12-31',
  };
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(
      JSON.stringify({
        id: '00000000-0000-4000-8000-000000000051',
        title: 'March shift',
        note: '',
        from_day: '2025-03-01',
        to_day: '2025-05-31',
        created_at: '2025-03-10T00:00:00.000Z',
        updated_at: '2025-03-10T00:00:00.000Z',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ),
  );
  vi.stubGlobal('fetch', fetchMock);

  const user = userEvent.setup();
  renderEraName({
    month: '2025-03',
    endMonth: '2025-05',
    initial: '',
    chapter: broaderChapter,
  });

  const input = screen.getByLabelText('Your name for this observed era');
  await user.type(input, 'March shift');
  await user.click(screen.getByRole('button', { name: 'Save era name' }));

  expect(await screen.findByRole('status')).toHaveTextContent(
    'Era name saved.',
  );
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe('/api/chapters');
  expect(init.method).toBe('POST');
  expect(JSON.parse(init.body)).toEqual({
    title: 'March shift',
    note: '',
    from_day: '2025-03-01',
    to_day: '2025-05-31',
  });
});

it('syncs the input when initial updates on late chapter load unless the user already edited it', async () => {
  const client = createQueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  const matchingChapter: ParsedChapter = {
    id: '00000000-0000-4000-8000-000000000060',
    title: 'Loaded era title',
    note: '',
    from_day: '2025-03-01',
    to_day: '2025-05-31',
  };

  const view = renderWithQuery(
    <EraName month="2025-03" endMonth="2025-05" initial="" chapter={null} />,
    client,
  );
  const input = screen.getByLabelText('Your name for this observed era');
  expect(input).toHaveValue('');

  view.rerender(
    <EraName
      month="2025-03"
      endMonth="2025-05"
      initial={matchingChapter.title}
      chapter={matchingChapter}
    />,
  );
  expect(input).toHaveValue('Loaded era title');

  const user = userEvent.setup();
  await user.clear(input);
  await user.type(input, 'User draft');

  view.rerender(
    <EraName
      month="2025-03"
      endMonth="2025-05"
      initial="Another server update"
      chapter={{ ...matchingChapter, title: 'Another server update' }}
    />,
  );
  expect(input).toHaveValue('User draft');
});
