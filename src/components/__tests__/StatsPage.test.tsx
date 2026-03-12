/** @vitest-environment happy-dom */
import { render, screen, waitFor } from '@testing-library/react';
import { expect, test, describe, vi, beforeEach } from 'vitest';
import { StatsPage } from '../StatsPage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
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
}));

// Mock useSettings
vi.mock('../hooks/useHistoricalStats', () => ({
    useSettings: () => ({
        settings: { timezone: 'UTC' },
        isLoading: false
    })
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
                <StatsPage token="mock-token" />
            </QueryClientProvider>
        );
        expect(document.body.querySelector('.text-[#1db954]')).toBeInTheDocument();
    });

    test('renders stats when data is loaded', async () => {
        const mockSummary = {
            total_plays: 100,
            total_ms: 3600000,
            unique_artists: 10,
            unique_tracks: 50
        };

        (global.fetch as any).mockImplementation((url: string) => {
            if (url.includes('/stats/summary')) return Promise.resolve({ ok: true, json: () => Promise.resolve(mockSummary) });
            if (url.includes('/stats/top-items')) return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
            if (url.includes('/stats/time-analysis')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ monthly: [], weekday: [] }) });
            return Promise.reject(new Error('Unknown URL'));
        });

        render(
            <QueryClientProvider client={queryClient}>
                <StatsPage token="mock-token" />
            </QueryClientProvider>
        );

        await waitFor(() => {
            expect(screen.getByText(/Your Spoty/i)).toBeInTheDocument();
        });
    });

    test('handles fetch error gracefully', async () => {
        (global.fetch as any).mockImplementation(() => Promise.reject(new Error('Fetch failed')));
        
        render(
            <QueryClientProvider client={queryClient}>
                <StatsPage token="mock-token" />
            </QueryClientProvider>
        );

        await waitFor(() => {
            expect(screen.getByText(/Failed to load stats/i)).toBeInTheDocument();
        });
    });
});
