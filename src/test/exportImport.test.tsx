/**
 * @vitest-environment jsdom
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ActivityPage } from '../components/ActivityPage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';

// Mock the hooks to avoid actual data fetching
vi.mock('../hooks/useSpotifyData', () => ({
    useRecentlyPlayed: () => ({
        data: { items: [] },
        isLoading: false
    })
}));

vi.mock('../hooks/useHistoricalStats', () => ({
    useHistoricalStats: () => ({
        stats: { total_plays: 1000 },
        loading: false
    }),
    useHistoricalHistory: () => ({
        data: { items: [] },
        isLoading: false,
        isFetching: false
    }),
    useActivityStats: () => ({
        data: [],
        isLoading: false
    }),
    useStopStats: () => ({
        data: [],
        isLoading: false
    }),
    useDailyTimeline: () => ({
        data: [],
        isLoading: false
    }),
    useSettings: () => ({
        settings: { timezone: 'UTC' },
        isLoading: false
    })
}));

const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            retry: false,
        },
    },
});

describe('ActivityPage - Export/Import', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        // Mock window.fetch
        global.fetch = vi.fn().mockImplementation(() => 
            Promise.resolve({
                ok: true,
                json: () => Promise.resolve({ items: [], playsImported: 50, genresImported: 10 })
            })
        ) as any;
        
        // Mock URL.createObjectURL and URL.revokeObjectURL for Export
        global.URL.createObjectURL = vi.fn(() => 'mock-url');
        global.URL.revokeObjectURL = vi.fn();
        
        // Mock alert
        global.alert = vi.fn();
    });

    it('should call /api/export with Authorization header when Export is clicked', async () => {
        const user = userEvent.setup();
        const token = 'fake-spotify-token';
        
        render(
            <QueryClientProvider client={queryClient}>
                <MemoryRouter>
                    <ActivityPage token={token} />
                </MemoryRouter>
            </QueryClientProvider>
        );

        const exportButton = await screen.findByRole('button', { name: /Export/i });
        await user.click(exportButton);

        expect(global.fetch).toHaveBeenCalledWith('/api/export', expect.objectContaining({
            headers: expect.objectContaining({
                Authorization: `Bearer ${token}`
            })
        }));
    });

    it('should call /api/import with Authorization header when a file is imported', async () => {
        const user = userEvent.setup();
        const token = 'fake-spotify-token';
        
        render(
            <QueryClientProvider client={queryClient}>
                <MemoryRouter>
                    <ActivityPage token={token} />
                </MemoryRouter>
            </QueryClientProvider>
        );

        const importInput = screen.getByLabelText(/Import/i) as HTMLInputElement;
        const file = new File(['{"play_history": []}'], 'export.json', { type: 'application/json' });
        
        await user.upload(importInput, file);

        await waitFor(() => {
            expect(global.fetch).toHaveBeenCalledWith('/api/import', expect.objectContaining({
                method: 'POST',
                headers: expect.objectContaining({
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                })
            }));
        });
        
        expect(global.alert).toHaveBeenCalledWith(expect.stringContaining('Import successful'));
    });
});
