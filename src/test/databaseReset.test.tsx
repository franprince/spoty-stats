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
    useSettings: () => ({
        settings: { timezone: 'UTC' },
        updateSetting: vi.fn(),
        isUpdating: false
    }),
    useResetDatabase: () => ({
        mutate: mockMutate,
        isPending: false
    })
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
