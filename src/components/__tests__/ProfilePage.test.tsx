/** @vitest-environment jsdom */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ProfilePage } from '../ProfilePage';
import { useProfile } from '../../hooks/useSpotifyData';
import { useSettings } from '../../hooks/useHistoricalStats';
import { MemoryRouter } from 'react-router-dom';
import { vi, expect, describe, it, beforeEach } from 'vitest';

const mockMutate = vi.fn();

vi.mock('../../hooks/useSpotifyData', () => ({
    useProfile: vi.fn(),
}));

vi.mock('../../hooks/useHistoricalStats', () => ({
    useSettings: vi.fn(() => ({
        settings: { timezone: 'UTC' },
        updateSetting: vi.fn(),
        isUpdating: false
    })),
    useResetDatabase: vi.fn(() => ({
        mutate: vi.fn(),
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

describe('ProfilePage', () => {
    const mockToken = 'test-token';
    const mockProfile = {
        display_name: 'Test User',
        email: 'test@example.com',
        product: 'premium',
        images: [{ url: 'test.jpg' }],
        followers: { total: 100 },
        country: 'US',
        external_urls: { spotify: 'https://spotify.com' }
    };

    const mockSettings = { timezone: 'UTC' };
    const mockUpdateSetting = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        (useProfile as any).mockReturnValue({ data: mockProfile, isLoading: false });
        (useSettings as any).mockReturnValue({ 
            settings: mockSettings, 
            updateSetting: mockUpdateSetting, 
            isUpdating: false 
        });
    });

    it('renders timezone selection and updates setting on change', async () => {
        render(
            <MemoryRouter>
                <ProfilePage token={mockToken} />
            </MemoryRouter>
        );

        expect(screen.getByText(/Time Zone Selection/i)).toBeInTheDocument();
        const select = screen.getByRole('combobox');
        expect(select).toHaveValue('UTC');

        fireEvent.change(select, { target: { value: 'America/New_York' } });

        expect(mockUpdateSetting).toHaveBeenCalledWith({
            key: 'timezone',
            value: 'America/New_York'
        });

        await waitFor(() => {
            expect(screen.getByText(/Saved/i)).toBeInTheDocument();
        });
    });

    it('renders successfully when followers data is missing', async () => {
        const profileWithoutFollowers = { ...mockProfile, followers: undefined };
        (useProfile as any).mockReturnValue({ data: profileWithoutFollowers, isLoading: false });

        render(
            <MemoryRouter>
                <ProfilePage token={mockToken} />
            </MemoryRouter>
        );

        expect(screen.getAllByText('0').length).toBeGreaterThan(0);
    });
});
