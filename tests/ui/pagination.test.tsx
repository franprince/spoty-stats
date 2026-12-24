import { useRef } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { Pagination } from '../../src/components/ui';
import { ImportHistory } from '../../src/components/archive/ImportHistory';
import { renderWithQuery } from './fixtures/query-harness';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('renders a semantic nav landmark with Button controls, range counter, and boundary disabled states', async () => {
  const user = userEvent.setup();
  const onPageChange = vi.fn();

  const { rerender } = render(
    <Pagination
      ariaLabel="Example pages"
      offset={0}
      pageSize={50}
      total={120}
      onPageChange={onPageChange}
    />,
  );

  const nav = screen.getByRole('navigation', { name: 'Example pages' });
  expect(nav).toHaveClass('ui-pagination');
  const prev = within(nav).getByRole('button', { name: 'Previous' });
  const next = within(nav).getByRole('button', { name: 'Next' });
  expect(prev).toHaveClass('ui-button');
  expect(next).toHaveClass('ui-button');
  expect(prev).toBeDisabled();
  expect(next).toBeEnabled();
  expect(within(nav).getByText('1–50 of 120')).toHaveClass(
    'ui-pagination-status',
  );

  await user.click(next);
  expect(onPageChange).toHaveBeenCalledWith(50);

  rerender(
    <Pagination
      ariaLabel="Example pages"
      offset={100}
      pageSize={50}
      total={120}
      onPageChange={onPageChange}
    />,
  );
  expect(within(nav).getByText('101–120 of 120')).toBeInTheDocument();
  expect(within(nav).getByRole('button', { name: 'Previous' })).toBeEnabled();
  expect(within(nav).getByRole('button', { name: 'Next' })).toBeDisabled();

  await user.click(within(nav).getByRole('button', { name: 'Previous' }));
  expect(onPageChange).toHaveBeenLastCalledWith(50);
});

it('supports loading, unknown totals, pending disabled state, and single-page visibility', () => {
  const onPageChange = vi.fn();
  const { rerender } = render(
    <Pagination
      ariaLabel="Activity pages"
      offset={0}
      pageSize={50}
      total={undefined}
      loading
      hideOnSinglePage={false}
      onPageChange={onPageChange}
    />,
  );
  expect(screen.getByText('Loading results…')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();

  // A later page without data (e.g. its request failed) can still go back
  rerender(
    <Pagination
      ariaLabel="Activity pages"
      offset={50}
      pageSize={50}
      total={undefined}
      hideOnSinglePage={false}
      onPageChange={onPageChange}
    />,
  );
  expect(screen.getByText('—')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Previous' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();

  // Unknown total (report-seeded rankings): Next stays enabled
  rerender(
    <Pagination
      ariaLabel="Ranking pages"
      offset={0}
      pageSize={50}
      total={null}
      onPageChange={onPageChange}
    />,
  );
  expect(screen.getByText('1–50')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();

  // Pending mutation disables both buttons
  rerender(
    <Pagination
      ariaLabel="Duplicate song pages"
      offset={20}
      pageSize={20}
      total={60}
      disabled
      onPageChange={onPageChange}
    />,
  );
  expect(screen.getByText('21–40 of 60')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();

  // Single-page total hides by default at offset 0
  rerender(
    <Pagination
      ariaLabel="Import history pages"
      offset={0}
      pageSize={20}
      total={15}
      onPageChange={onPageChange}
    />,
  );
  expect(
    screen.queryByRole('navigation', { name: 'Import history pages' }),
  ).not.toBeInTheDocument();
});

it('scrolls the target list container into view on page change', async () => {
  const user = userEvent.setup();
  const scrollIntoView = vi.fn();
  const onPageChange = vi.fn();

  function Harness() {
    const ref = useRef<HTMLDivElement>(null);
    return (
      <>
        <div
          ref={(node) => {
            ref.current = node;
            if (node) node.scrollIntoView = scrollIntoView;
          }}
        />
        <Pagination
          ariaLabel="List pages"
          offset={0}
          pageSize={20}
          total={45}
          scrollTargetRef={ref}
          onPageChange={onPageChange}
        />
      </>
    );
  }

  render(<Harness />);
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(onPageChange).toHaveBeenCalledWith(20);
  expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
});

it('renders ImportHistory pagination as a nav landmark with Button controls and scrolls on page change', async () => {
  const user = userEvent.setup();
  const scrollIntoView = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const offset = Number(
        new URL(url, 'http://localhost').searchParams.get('offset') ?? 0,
      );
      return Response.json({
        total: 45,
        imports: [
          {
            id: `imp-${offset}`,
            name: `export-${offset}.json`,
            source: 'extended',
            records: 100,
            rejected: 0,
            imported_at: '2026-09-12T12:00:00Z',
          },
        ],
      });
    }),
  );

  const { container } = renderWithQuery(<ImportHistory />);
  await screen.findByText('export-0.json');

  const scrollBox = container.querySelector('.ui-table-scroll') as HTMLElement;
  scrollBox.scrollIntoView = scrollIntoView;

  const nav = screen.getByRole('navigation', { name: 'Import history pages' });
  expect(within(nav).getByText('1–20 of 45')).toBeInTheDocument();
  expect(within(nav).getByRole('button', { name: 'Previous' })).toBeDisabled();
  const next = within(nav).getByRole('button', { name: 'Next' });
  expect(next).toHaveClass('ui-button');

  await user.click(next);
  expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
  expect(await screen.findByText('export-20.json')).toBeInTheDocument();
  expect(within(nav).getByText('21–40 of 45')).toBeInTheDocument();
});
