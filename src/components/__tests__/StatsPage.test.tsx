/** @vitest-environment jsdom */
import { render, screen, waitFor } from '@testing-library/react';
import { expect, test, describe, vi, beforeEach } from 'vitest';
import { StatsPage } from '../StatsPage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import '@testing-library/jest-dom';

// Mock framer-motion
vi.mock('framer-motion', () => ({
    motion: {
        div: ({ children, className, ...props }: any) => <div className={className} {...props}>{children}</div>,
        h1: ({ children, className, ...props }: any) => <h1 className={className} {...props}>{children}</h1>,
        h2: ({ children, className, ...props }: any) => <h2 className={className} {...props}>{children}</h2>,
        h3: ({ children, className, ...props }: any) => <h3 className={className} {...props}>{children}</h3>,
        p: ({ children, className, ...props }: any) => <p className={className} {...props}>{children}</p>,
        span: ({ children, className, ...props }: any) => <span className={className} {...props}>{children}</span>,
        button: ({ children, className, ...props }: any) => <button className={className} {...props}>{children}</button>,
    },
    AnimatePresence: ({ children }: any) => <>{children}</>,
}));

// Mock recharts
vi.mock('recharts', () => ({
    ResponsiveContainer: ({ children }: any) => <div style={{ width: '100%', height: '100%' }}>{children}</div>,
    BarChart: ({ children }: any) => <div>{children}</div>,
    Bar: () => <div />,
    XAxis: () => <div />,
    YAxis: () => <div />,
    Tooltip: () => <div />,
    Cell: () => <div />,
    AreaChart: ({ children }: any) => <div>{children}</div>,
    Area: () => <div />,
    PieChart: () => <div />,
    Pie: () => <div />,
}));

// Mock lucide-react (Sparkles is used for loading)
vi.mock('lucide-react', async () => {
    const actual = await vi.importActual('lucide-react');
    return {
        ...actual as any,
        Sparkles: ({ 'data-testid': testId }: any) => <div data-testid="loading-sparkles" />
    };
});

// Mock useSettings
vi.mock('../hooks/useHistoricalStats', () => ({
    useSettings: () => ({
        settings: { timezone: 'UTC' },
        isLoading: false
    }),
    useTopTrackRace: () => ({ data: [], isLoading: false }),
    useWeeklyTopTrack: () => ({ data: [], isLoading: false }),
    useWeeklyPodium: () => ({ data: [], isLoading: false }),
    useActivityStats: () => ({ data: [], isLoading: false }),
    useDailyTimeline: () => ({ data: [], isLoading: false }),
    useDashboardStats: () => ({ data: {}, isLoading: false }),
    useRefreshDashboardStats: () => ({ mutate: vi.fn(), isPending: false })
}));

describe('StatsPage', () => {
    const queryClient = new QueryClient({
        defaultOptions: {
            queries: {
                retry: false,
            },
        },
    });

    beforeEach(() => {
        vi.clearAllMocks();
        global.fetch = vi.fn() as any;
    });

    test('renders loading state initially', () => {
        (global.fetch as any).mockImplementation(() => new Promise(() => {})); // Never resolves
        render(
            <QueryClientProvider client={queryClient}>
                <MemoryRouter>
                    <StatsPage token="mock-token" />
                </MemoryRouter>
            </QueryClientProvider>
        );
        expect(screen.getByTestId('loading-sparkles')).toBeInTheDocument();
    });

    test('renders stats vault when data is loaded', async () => {
        const mockSummary = {
            total_plays: 100,
            total_ms: 3600000,
            unique_artists: 10,
            unique_tracks: 50
        };

        (global.fetch as any).mockImplementation((url: string) => {
            if (url.includes('/stats/summary')) return Promise.resolve({ ok: true, json: () => Promise.resolve(mockSummary) });
            if (url.includes('/stats/top-items')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ items: [] }) });
            if (url.includes('/stats/time-analysis')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ monthly: [], weekday: [] }) });
            if (url.includes('/stats/genres')) return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
            if (url.includes('/stats/diversity')) return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
            return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
        });

        render(
            <QueryClientProvider client={queryClient}>
                <MemoryRouter>
                    <StatsPage token="mock-token" />
                </MemoryRouter>
            </QueryClientProvider>
        );

        await waitFor(() => {
            expect(screen.getByText(/Vault/i)).toBeInTheDocument();
        });
    });

    test('handles fetch error gracefully', async () => {
        (global.fetch as any).mockImplementation(() => Promise.reject(new Error('Fetch failed')));
        
        render(
            <QueryClientProvider client={queryClient}>
                <MemoryRouter>
                    <StatsPage token="mock-token" />
                </MemoryRouter>
            </QueryClientProvider>
        );

        await waitFor(() => {
            expect(screen.getByText(/Failed to load stats/i)).toBeInTheDocument();
        });
    });

    test('shows 24 items in Hall of Fame and Collections with no grayscale', async () => {
        const mockArtists = Array.from({ length: 30 }, (_, i) => ({
            id: `artist-${i}`,
            name: `Artist ${i}`,
            play_count: 100 - i,
            album_image: 'mock-image.jpg'
        }));
        const mockAlbums = Array.from({ length: 30 }, (_, i) => ({
            id: `album-${i}`,
            name: `Album ${i}`,
            play_count: 50 - i,
            album_image: 'mock-image.jpg'
        }));
        const mockSummary = {
            total_plays: 5000,
            total_ms: 36000000,
            unique_artists: 30,
            unique_tracks: 100
        };

        (global.fetch as any).mockImplementation((url: string) => {
            if (url.includes('/stats/summary')) return Promise.resolve({ ok: true, json: () => Promise.resolve(mockSummary) });
            if (url.includes('/stats/top-items?type=artists')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ items: mockArtists }) });
            if (url.includes('/stats/top-items?type=albums')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ items: mockAlbums }) });
            if (url.includes('/stats/top-items?type=tracks')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ items: [] }) });
            if (url.includes('/stats/time-analysis')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ monthly: [], weekday: [] }) });
            if (url.includes('/stats/genres')) return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
            if (url.includes('/stats/diversity')) return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
            return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
        });

        render(
            <QueryClientProvider client={queryClient}>
                <MemoryRouter>
                    <StatsPage token="mock-token" />
                </MemoryRouter>
            </QueryClientProvider>
        );

        // Wait for deep dive view to render by checking for some unique text
        await waitFor(() => {
            expect(screen.getByText(/Vault/i)).toBeInTheDocument();
        });

        // Check Artists
        const artistImages = await screen.findAllByAltText(/Artist \d+/i);
        expect(artistImages).toHaveLength(24);
        artistImages.forEach(img => {
            expect(img).not.toHaveClass('grayscale');
        });

        // Check Albums
        const albumImages = await screen.findAllByAltText(/Album \d+/i);
        expect(albumImages).toHaveLength(24);
        albumImages.forEach(img => {
            expect(img).not.toHaveClass('grayscale');
        });
    });
});
