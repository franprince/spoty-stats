/**
 * @vitest-environment jsdom
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ArtistPage } from '../components/ArtistPage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';

// Mock the hooks
vi.mock('../hooks/useSpotifyData', () => ({
    useArtist: () => ({
        data: {
            total_plays: 100,
            total_ms: 300000,
            top_tracks: [],
            albums: [],
            artist: {
                id: 'artist123',
                name: 'Test Artist',
                image: 'old-image.jpg',
                popularity: 50,
                followers: 1000,
                genres: '["pop"]'
            }
        },
        isLoading: false
    }),
    useArtistAlbums: () => ({
        data: [],
        isLoading: false
    })
}));

// Mock common Lucide icons used in components
vi.mock('lucide-react', () => ({
    RefreshCcw: (props: any) => <div data-testid="icon-RefreshCcw" {...props} />,
    Play: (props: any) => <div data-testid="icon-Play" {...props} />,
    Clock: (props: any) => <div data-testid="icon-Clock" {...props} />,
    Star: (props: any) => <div data-testid="icon-Star" {...props} />,
    Disc: (props: any) => <div data-testid="icon-Disc" {...props} />,
    ChevronRight: (props: any) => <div data-testid="icon-ChevronRight" {...props} />,
    ChevronLeft: (props: any) => <div data-testid="icon-ChevronLeft" {...props} />,
    ArrowLeft: (props: any) => <div data-testid="icon-ArrowLeft" {...props} />,
    Calendar: (props: any) => <div data-testid="icon-Calendar" {...props} />,
    Users: (props: any) => <div data-testid="icon-Users" {...props} />,
    BarChart3: (props: any) => <div data-testid="icon-BarChart3" {...props} />,
    Music: (props: any) => <div data-testid="icon-Music" {...props} />,
    History: (props: any) => <div data-testid="icon-History" {...props} />
}));

const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            retry: false,
        },
    },
});

describe('ArtistPage Refresh Functionality', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        global.fetch = vi.fn().mockImplementation(() => 
            Promise.resolve({
                ok: true,
                json: () => Promise.resolve({ message: 'Refreshed' })
            })
        ) as any;
    });

    it('should call /api/artist-stats with force_refresh=true when refresh button is clicked', async () => {
        const user = userEvent.setup();
        const token = 'fake-token';
        const artistId = 'artist123';

        render(
            <QueryClientProvider client={queryClient}>
                <MemoryRouter initialEntries={[`/artist/${artistId}`]}>
                    <Routes>
                        <Route path="/artist/:id" element={<ArtistPage token={token} />} />
                    </Routes>
                </MemoryRouter>
            </QueryClientProvider>
        );

        // Find the refresh button
        const refreshButton = await screen.findByRole('button', { name: /Refresh Information/i });
        await user.click(refreshButton);

        // Verify fetch was called with correct parameters
        await waitFor(() => {
            expect(global.fetch).toHaveBeenCalledWith(
                expect.stringContaining('force_refresh=true'),
                expect.objectContaining({
                    headers: expect.objectContaining({
                        Authorization: `Bearer ${token}`
                    })
                })
            );
        });
    });

    it('should show loading state while refreshing', async () => {
        const user = userEvent.setup();
        const token = 'fake-token';
        const artistId = 'artist123';

        // Make fetch slow
        global.fetch = vi.fn().mockImplementation(() => 
            new Promise(resolve => setTimeout(() => resolve({ 
                ok: true, 
                json: () => Promise.resolve({ message: 'Refreshed' }) 
            }), 200))
        ) as any;

        render(
            <QueryClientProvider client={queryClient}>
                <MemoryRouter initialEntries={[`/artist/${artistId}`]}>
                    <Routes>
                        <Route path="/artist/:id" element={<ArtistPage token={token} />} />
                    </Routes>
                </MemoryRouter>
            </QueryClientProvider>
        );

        const refreshButton = await screen.findByRole('button', { name: /Refresh Information/i });
        await user.click(refreshButton);

        // Check for "Refreshing..." text (it might take a tick to appear)
        const loadingText = await screen.findByText(/Refreshing/i);
        expect(loadingText).toBeInTheDocument();
        
        await waitFor(() => {
            expect(screen.getByText(/Refresh Information/i)).toBeInTheDocument();
        });
    });
});
