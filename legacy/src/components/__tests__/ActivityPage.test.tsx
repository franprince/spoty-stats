/** @vitest-environment jsdom */
import { render, screen, fireEvent } from '@testing-library/react';
import { expect, test, describe, vi, beforeEach } from 'vitest';
import { ActivityPage } from '../ActivityPage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useRecentlyPlayed } from '../../hooks/useSpotifyData';
import { useHistoricalStats, useHistoricalHistory, useActivityStats, useStopStats, useDailyTimeline } from '../../hooks/useHistoricalStats';
import '@testing-library/jest-dom';

// Mock the hooks
vi.mock('../../hooks/useSpotifyData', () => ({
    useRecentlyPlayed: vi.fn(),
}));

vi.mock('../../hooks/useHistoricalStats', () => ({
    useHistoricalStats: vi.fn(() => ({ stats: { total_plays: 0 } })),
    useHistoricalHistory: vi.fn(() => ({ data: [], isLoading: false, isFetching: false })),
    useActivityStats: vi.fn(() => ({ data: [] })),
    useStopStats: vi.fn(() => ({ data: [] })),
    useDailyTimeline: vi.fn(() => ({ data: [] })),
    useSettings: vi.fn(() => ({ settings: { timezone: 'UTC' }, updateSetting: vi.fn(), isUpdating: false })),
    useSystemStatus: vi.fn(() => ({ data: { workers: { syncing: false, enriching: false }, queue: { track: {}, artist: {}, album: {} }, database: { lastQueries: [] }, timestamps: {} } })),
    useResetDatabase: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
    useEnrichMetadata: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
    usePendingEnrichment: vi.fn(() => ({ data: { ids: [] }, isLoading: false, refetch: vi.fn() })),
    useManualEnrichmentSteps: vi.fn(() => ({
        createPlaylist: { mutateAsync: vi.fn() },
        addTracks: { mutateAsync: vi.fn() },
        extractData: { mutateAsync: vi.fn() },
        deletePlaylist: { mutateAsync: vi.fn() }
    })),
    useWeeklyTopTrack: vi.fn(() => ({ data: [], isLoading: false })),
    useWeeklyPodium: vi.fn(() => ({ data: [], isLoading: false })),
    useTopTrackRace: vi.fn(() => ({ data: [], isLoading: false })),
    useRefreshDashboardStats: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
}));

// Mock components to simplify

vi.mock('../RecentActivity', () => ({
    RecentActivity: ({ items }: { items: any[] }) => (
        <div data-testid="recent-activity">
            {items.map((item, i) => (
                <div key={item.played_at + i} data-testid="activity-item">
                    {item.track.name} - {item.played_at}
                </div>
            ))}
        </div>
    )
}));

// Mock IntersectionObserver
const mockObserve = vi.fn();
const mockDisconnect = vi.fn();

class MockIntersectionObserver {
    observe = mockObserve;
    disconnect = mockDisconnect;
    unobserve = vi.fn();
    takeRecords = vi.fn();
}

window.IntersectionObserver = MockIntersectionObserver as any;

const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            retry: false,
        },
    },
});

const mockToken = 'test-token';

describe('ActivityPage', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        
        // Default mock implementations
        (useRecentlyPlayed as any).mockReturnValue({ data: { items: [] }, isLoading: false });
        (useHistoricalStats as any).mockReturnValue({ stats: { total_plays: 100 } });
        (useHistoricalHistory as any).mockReturnValue({ data: [], isLoading: false, isFetching: false });
        (useActivityStats as any).mockReturnValue({ data: [] });
        (useStopStats as any).mockReturnValue({ data: [] });
        (useDailyTimeline as any).mockReturnValue({ data: [] });
    });

    const renderPage = () => render(
        <QueryClientProvider client={queryClient}>
            <ActivityPage token={mockToken} />
        </QueryClientProvider>
    );

    test('renders activity title and basic structure', () => {
        renderPage();
        expect(screen.getByText(/Activity & Insights/i)).toBeInTheDocument();
    });

    test('merges Spotify and DB history correctly', () => {
        const spotifyItem = {
            played_at: '2024-03-12T10:00:00Z',
            track: { id: 's1', name: 'Spotify Track', album: { images: [] }, artists: [{ name: 'A1' }] }
        };
        const dbItem = {
            played_at: '2024-03-12T09:00:00Z',
            track: {
                id: 'd1',
                name: 'DB Track',
                album: { images: [{ url: 'img' }] },
                artists: [{ name: 'A2' }]
            }
        };

        (useRecentlyPlayed as any).mockReturnValue({ 
            data: { items: [spotifyItem] }, 
            isLoading: false 
        });
        (useHistoricalHistory as any).mockReturnValue({ 
            data: { items: [dbItem] }, 
            isLoading: false, 
            isFetching: false 
        });

        renderPage();

        const items = screen.getAllByTestId('activity-item');
        expect(items).toHaveLength(2);
        expect(screen.getByText(/Spotify Track/i)).toBeInTheDocument();
        expect(screen.getByText(/DB Track/i)).toBeInTheDocument();
        
        // Verify order (newest first)
        expect(items[0]).toHaveTextContent('Spotify Track');
        expect(items[1]).toHaveTextContent('DB Track');
    });

    test('navigates time ranges', () => {
        renderPage();
        
        const weekButton = screen.getByText('1W');
        fireEvent.click(weekButton);
        
        // When 1W is active, Chevron buttons should appear
        expect(screen.getByTitle('Previous Period')).toBeInTheDocument();
        expect(screen.getByTitle('Next Period')).toBeInTheDocument();
        
        expect(screen.getByText('VIEWING PERIOD')).toBeInTheDocument();
    });

    test('shows end of history message when hasMore is false', () => {
        const dbItems = Array(10).fill(null).map((_, i) => ({
            played_at: `2024-03-12T09:${String(i).padStart(2, '0')}:00Z`,
            track: {
                id: `d${i}`,
                name: `DB Track ${i}`,
                album: { images: [{ url: 'img' }] },
                artists: [{ name: 'A2' }]
            }
        }));

        (useHistoricalHistory as any).mockReturnValue({ 
            data: { items: dbItems }, 
            isLoading: false, 
            isFetching: false 
        });

        renderPage();
        
        // Since limit defaults to 100 in Dashboard logic (and ActivityPage), 10 items means hasMore is false
        // But the message only shows if items.length > 50 in ActivityPage.tsx (line 357)
        // We need unique timestamps otherwise the Map in ActivityPage will collapse them
        const dbItemsLarge = Array(60).fill(null).map((_, i) => ({
            played_at: `2024-03-12T09:${String(i).padStart(2, '0')}:00Z`,
            track: {
                id: `d${i}`,
                name: `DB Track ${i}`,
                album: { images: [{ url: 'img' }] },
                artists: [{ name: 'A2' }]
            }
        }));
        (useHistoricalHistory as any).mockReturnValue({ 
            data: { items: dbItemsLarge }, 
            isLoading: false, 
            isFetching: false 
        });

        renderPage();
        expect(screen.getByText(/End of tracked activity/i)).toBeInTheDocument();
    });

    test('triggers infinite scroll', () => {
        const dbItemsFull = Array(100).fill(null).map((_, i) => ({
            played_at: `2024-03-12T09:${String(i).padStart(2, '0')}:00Z`,
            track: {
                id: `d${i}`,
                name: `DB Track ${i}`,
                album: { images: [{ url: 'img' }] },
                artists: [{ name: 'A2' }]
            }
        }));

        (useHistoricalHistory as any).mockReturnValue({ 
            data: { items: dbItemsFull, has_more: true }, 
            isLoading: false, 
            isFetching: false 
        });

        renderPage();
        
        // IntersectionObserver target should be observed
        expect(mockObserve).toHaveBeenCalled();
    });

    test('renders history correctly when Spotify API is down', () => {
        const dbItem = {
            played_at: '2024-03-12T09:00:00Z',
            track: {
                id: 'd1',
                name: 'DB Track (Offline)',
                album: { images: [{ url: 'img' }] },
                artists: [{ name: 'A2' }]
            }
        };

        // Spotify hook returns error
        (useRecentlyPlayed as any).mockReturnValue({ 
            data: null, 
            isLoading: false,
            isError: true,
            error: new Error('Network Error')
        });
        
        // DB hook still returns data
        (useHistoricalHistory as any).mockReturnValue({ 
            data: { items: [dbItem] }, 
            isLoading: false, 
            isFetching: false 
        });

        renderPage();

        // Should still show DB items
        expect(screen.getByText(/DB Track \(Offline\)/i)).toBeInTheDocument();
        expect(screen.queryByText(/Spotify Track/i)).not.toBeInTheDocument();
    });

    test('does not crash when API returns non-array data (robustness check)', () => {
        // Mock API returns null or empty object instead of items array
        (useRecentlyPlayed as any).mockReturnValue({ 
            data: null, 
            isLoading: false 
        });
        (useHistoricalHistory as any).mockReturnValue({ 
            data: { error: 'Not Found' }, // Not an array of items
            isLoading: false, 
            isFetching: false 
        });

        // This should not throw "TypeError: items.map is not a function"
        expect(() => renderPage()).not.toThrow();
        
        // Should show empty state message or just no items without crashing
        expect(screen.getByText(/Activity & Insights/i)).toBeInTheDocument();
        expect(screen.queryByTestId('activity-item')).not.toBeInTheDocument();
    });
});
