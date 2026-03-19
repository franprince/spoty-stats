/**
 * @vitest-environment jsdom
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProfilePage } from '../components/ProfilePage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';

// Mock the hooks
vi.mock('../hooks/useSpotifyData', () => ({
    useProfile: () => ({
        data: {
            display_name: 'Test User',
            product: 'premium',
            images: [],
            email: 'test@example.com',
            followers: { total: 100 },
            country: 'US',
            external_urls: { spotify: 'https://spotify.com' }
        },
        isLoading: false
    })
}));

const mockMutate = vi.fn();
vi.mock('../hooks/useHistoricalStats', () => ({
    useSettings: vi.fn(() => ({
        settings: { timezone: 'UTC' },
        updateSetting: vi.fn(),
        isUpdating: false
    })),
    useResetDatabase: vi.fn(() => ({
        mutate: mockMutate,
        isPending: false
    })),
    useEnrichMetadata: vi.fn(() => ({
        mutate: vi.fn(),
        isPending: false
    })),
    useSystemStatus: vi.fn(() => ({
        data: { 
            workers: { syncing: false, enriching: false }, 
            queue: { track: {}, artist: {}, album: {}, latest_failures: [] }, 
            database: { lastQueries: [], avgDuration: 0, totalQueries: 0 }, 
            timestamps: {} 
        }
    })),
    useRefreshDashboardStats: vi.fn(() => ({
        mutate: vi.fn(),
        isPending: false
    })),
    usePendingEnrichment: vi.fn(() => ({
        data: { ids: [] },
        isLoading: false,
        refetch: vi.fn()
    })),
    useManualEnrichmentSteps: vi.fn(() => ({
        createPlaylist: { mutateAsync: vi.fn() },
        addTracks: { mutateAsync: vi.fn() },
        extractData: { mutateAsync: vi.fn() },
        deletePlaylist: { mutateAsync: vi.fn() }
    })),
    useHistoricalStats: vi.fn(() => ({ stats: { total_plays: 0 } })),
    useHistoricalHistory: vi.fn(() => ({ data: [], isLoading: false, isFetching: false })),
    useActivityStats: vi.fn(() => ({ data: [] })),
    useStopStats: vi.fn(() => ({ data: [] })),
    useDailyTimeline: vi.fn(() => ({ data: [] })),
    useWeeklyTopTrack: vi.fn(() => ({ data: [], isLoading: false })),
    useWeeklyPodium: vi.fn(() => ({ data: [], isLoading: false })),
    useTopTrackRace: vi.fn(() => ({ data: [], isLoading: false })),
}));

const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            retry: false,
        },
    },
});

describe('ProfilePage - Nuclear Option', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('should show the reset confirmation when clicking "Initiate Reset"', async () => {
        const user = userEvent.setup();
        render(
            <QueryClientProvider client={queryClient}>
                <MemoryRouter>
                    <ProfilePage token="fake-token" />
                </MemoryRouter>
            </QueryClientProvider>
        );
 
        const initiateButton = await screen.findByText(/Initiate Reset/i);
        expect(initiateButton).toBeInTheDocument();
 
        await user.click(initiateButton);
 
        expect(await screen.findByText(/Confirm Destruction/i)).toBeInTheDocument();
        expect(screen.getByText(/Cancel/i)).toBeInTheDocument();
    });
 
    it('should call the reset function when confirming', async () => {
        const user = userEvent.setup();
        render(
            <QueryClientProvider client={queryClient}>
                <MemoryRouter>
                    <ProfilePage token="fake-token" />
                </MemoryRouter>
            </QueryClientProvider>
        );
 
        const initiateButton = await screen.findByText(/Initiate Reset/i);
        await user.click(initiateButton);
        
        const confirmButton = await screen.findByText(/Confirm Destruction/i);
        await user.click(confirmButton);
 
        expect(mockMutate).toHaveBeenCalled();
    });
 
    it('should hide confirmation when clicking "Cancel"', async () => {
        const user = userEvent.setup();
        render(
            <QueryClientProvider client={queryClient}>
                <MemoryRouter>
                    <ProfilePage token="fake-token" />
                </MemoryRouter>
            </QueryClientProvider>
        );
 
        const initiateButton = await screen.findByText(/Initiate Reset/i);
        await user.click(initiateButton);
        
        const cancelButton = await screen.findByText(/Cancel/i);
        await user.click(cancelButton);
 
        await waitFor(() => {
            expect(screen.queryByText(/Confirm Destruction/i)).not.toBeInTheDocument();
        });
        expect(screen.getByText(/Initiate Reset/i)).toBeInTheDocument();
    });
});
