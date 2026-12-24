import { afterEach, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { EraName } from '../../src/components/listening-stories/EraName';
import { createQueryClient, renderWithQuery } from './fixtures/query-harness';

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderEraName(props: { month: string; initial: string }) {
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

it('saves a trimmed era name with POST, shows saved status, and invalidates queries', async () => {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(
      JSON.stringify({
        month: '2025-03',
        name: 'Spring discoveries',
        updated_at: '2025-03-10T00:00:00.000Z',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ),
  );
  vi.stubGlobal('fetch', fetchMock);

  const user = userEvent.setup();
  const { invalidateSpy } = renderEraName({ month: '2025-03', initial: '' });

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
  expect(url).toBe('/api/listening-era-names');
  expect(init.method).toBe('POST');
  expect(JSON.parse(init.body)).toEqual({
    month: '2025-03',
    name: 'Spring discoveries',
  });
  expect(invalidateSpy).toHaveBeenCalledWith({
    queryKey: ['listening-stories'],
  });
  expect(invalidateSpy).toHaveBeenCalledWith({
    queryKey: ['era-names'],
  });
  expect(invalidateSpy).not.toHaveBeenCalledWith({
    queryKey: ['chapters'],
  });
});

it('switches to Remove era name when clearing a saved era, sends DELETE, clears whitespace, and shows removed status', async () => {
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
          month: '2025-03',
          name: 'Autumn folk',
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

it('syncs the input when initial updates unless the user already edited it', async () => {
  const client = createQueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  const view = renderWithQuery(<EraName month="2025-03" initial="" />, client);
  const input = screen.getByLabelText('Your name for this observed era');
  expect(input).toHaveValue('');

  view.rerender(<EraName month="2025-03" initial="Loaded era title" />);
  expect(input).toHaveValue('Loaded era title');

  const user = userEvent.setup();
  await user.clear(input);
  await user.type(input, 'User draft');

  view.rerender(<EraName month="2025-03" initial="Another server update" />);
  expect(input).toHaveValue('User draft');
});

it('preserves a draft typed while a save request is pending even after initial updates', async () => {
  let resolveRequest!: (response: Response) => void;
  const fetchMock = vi.fn().mockImplementation(
    () =>
      new Promise<Response>((resolve) => {
        resolveRequest = resolve;
      }),
  );
  vi.stubGlobal('fetch', fetchMock);

  const user = userEvent.setup();
  const view = renderEraName({ month: '2025-03', initial: '' });
  const input = screen.getByLabelText('Your name for this observed era');

  await user.type(input, 'First draft');
  await user.click(screen.getByRole('button', { name: 'Save era name' }));

  expect(fetchMock).toHaveBeenCalledTimes(1);

  await user.type(input, ' revised');
  expect(input).toHaveValue('First draft revised');

  resolveRequest(
    new Response(
      JSON.stringify({
        month: '2025-03',
        name: 'First draft',
        updated_at: '2025-03-10T00:00:00.000Z',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ),
  );

  expect(await screen.findByRole('status')).toHaveTextContent(
    'Era name saved.',
  );

  view.rerender(<EraName month="2025-03" initial="First draft" />);
  expect(input).toHaveValue('First draft revised');
});

it('preserves a draft typed while a delete request is pending even after initial clears', async () => {
  let resolveRequest!: (response: Response) => void;
  const fetchMock = vi.fn().mockImplementation(
    () =>
      new Promise<Response>((resolve) => {
        resolveRequest = resolve;
      }),
  );
  vi.stubGlobal('fetch', fetchMock);

  const user = userEvent.setup();
  const view = renderEraName({
    month: '2025-03',
    initial: 'Spring discoveries',
  });
  const input = screen.getByLabelText('Your name for this observed era');

  await user.clear(input);
  await user.click(screen.getByRole('button', { name: 'Remove era name' }));

  expect(fetchMock).toHaveBeenCalledTimes(1);

  await user.type(input, 'Replacement draft');
  expect(input).toHaveValue('Replacement draft');

  resolveRequest(
    new Response(JSON.stringify({ deleted: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

  expect(await screen.findByRole('status')).toHaveTextContent(
    'Era name removed.',
  );

  view.rerender(<EraName month="2025-03" initial="" />);
  expect(input).toHaveValue('Replacement draft');
});
