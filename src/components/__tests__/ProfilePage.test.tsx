/** @vitest-environment jsdom */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ProfilePage } from '../ProfilePage';
import { useProfile } from '../../hooks/useSpotifyData';
import { useSettings } from '../../hooks/useHistoricalStats';
import { MemoryRouter } from 'react-router-dom';
import { vi, expect, describe, it, beforeEach } from 'vitest';

vi.mock('../../hooks/useSpotifyData', () => ({
    useProfile: vi.fn(),
}));

vi.mock('../../hooks/useHistoricalStats', () => ({
    useSettings: vi.fn(),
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

        expect(screen.getByText('Time Zone')).toBeInTheDocument();
        const select = screen.getByRole('combobox');
        expect(select).toHaveValue('UTC');

        fireEvent.change(select, { target: { value: 'America/New_York' } });

        expect(mockUpdateSetting).toHaveBeenCalledWith({
            key: 'timezone',
            value: 'America/New_York'
        });

        await waitFor(() => {
            expect(screen.getByText('Saved')).toBeInTheDocument();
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

        expect(screen.getByText('0')).toBeInTheDocument();
    });
});
