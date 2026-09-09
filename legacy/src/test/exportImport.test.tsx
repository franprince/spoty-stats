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
        global.fetch = vi.fn().mockImplementation((url) => {
            if (url === '/api/export') {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve({ 
                        play_history: [], 
                        tracks: [], 
                        artists: [],
                        user_settings: []
                    })
                });
            }
            return Promise.resolve({
                ok: true,
                json: () => Promise.resolve({ 
                    message: 'Import processed successfully',
                    playsImported: 50, 
                    tracksImported: 20, 
                    artistsImported: 10 
                })
            });
        }) as any;
        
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
        const file = new File(['{"play_history": [], "tracks": []}'], 'export.json', { type: 'application/json' });
        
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
        expect(global.alert).toHaveBeenCalledWith(expect.stringContaining('50 play history entries'));
    });

    it('should handle SQL injection attempts in imported file gracefully', async () => {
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
        // Malicious payload in track_name
        const maliciousPayload = {
            play_history: [{
                played_at: '2023-01-01T00:00:00Z',
                track_id: '123',
                track_name: "'); DROP TABLE play_history; --",
                artist_names: 'Some artist'
            }]
        };
        const file = new File([JSON.stringify(maliciousPayload)], 'malicious.json', { type: 'application/json' });
        
        await user.upload(importInput, file);

        await waitFor(() => {
            expect(global.fetch).toHaveBeenCalledWith('/api/import', expect.objectContaining({
                method: 'POST',
                body: expect.stringContaining("'); DROP TABLE play_history; --")
            }));
        });
        
        // The server implementation uses prepared statements ($name), so this is safe.
        // We verify the frontend still completes the flow without crashing.
        expect(global.alert).toHaveBeenCalledWith(expect.stringContaining('Import successful'));
    });

    it('should handle XSS payloads in imported file safely', async () => {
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
        // XSS payload in artist_names
        const xssPayload = {
            play_history: [{
                played_at: '2023-01-01T00:00:00Z',
                track_id: '456',
                track_name: 'Safe Track',
                artist_names: '<img src=x onerror=alert(1)>'
            }]
        };
        const file = new File([JSON.stringify(xssPayload)], 'xss.json', { type: 'application/json' });
        
        await user.upload(importInput, file);

        await waitFor(() => {
            expect(global.fetch).toHaveBeenCalledWith('/api/import', expect.objectContaining({
                method: 'POST',
                body: expect.stringContaining("<img src=x onerror=alert(1)>")
            }));
        });
        
        expect(global.alert).toHaveBeenCalledWith(expect.stringContaining('Import successful'));
    });
});
