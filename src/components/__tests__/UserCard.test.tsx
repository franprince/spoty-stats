/** @vitest-environment jsdom */
import { render, screen, fireEvent, within } from '@testing-library/react';
import { UserCard } from '../UserCard';
import { MemoryRouter } from 'react-router-dom';
import { vi, expect, describe, it, beforeEach } from 'vitest';

const mockNavigate = vi.fn();
const mockLocation = { pathname: '/dashboard' };

vi.mock('framer-motion', () => ({
    motion: {
        div: ({ children, whileTap, ...props }: any) => <div {...props}>{children}</div>,
        header: ({ children, whileTap, ...props }: any) => <header {...props}>{children}</header>,
        button: ({ children, whileTap, ...props }: any) => <button {...props}>{children}</button>,
    },
    AnimatePresence: ({ children }: any) => <>{children}</>,
}));

vi.mock('react-router-dom', async () => {
    const actual = await vi.importActual('react-router-dom');
    return {
        ...actual,
        useNavigate: () => mockNavigate,
        useLocation: () => mockLocation,
    };
});

describe('UserCard', () => {
    const mockProfile = {
        display_name: 'Test Artist',
        product: 'premium',
        images: [{ url: 'test.jpg' }],
        followers: { total: 1000 }
    };
    const mockOnLogout = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('renders profile information correctly', () => {
        render(
            <MemoryRouter>
                <UserCard profile={mockProfile} onLogout={mockOnLogout} />
            </MemoryRouter>
        );

        expect(screen.getByText('Test Artist')).toBeInTheDocument();
        expect(screen.getByText('1,000 followers')).toBeInTheDocument();
    });

    it('navigates to dashboard when dashboard link is clicked', () => {
        render(
            <MemoryRouter>
                <UserCard profile={mockProfile} onLogout={mockOnLogout} />
            </MemoryRouter>
        );

        const desktopNav = document.querySelector('nav.hide-on-mobile');
        expect(desktopNav).toBeInTheDocument();
        const dashboardButton = within(desktopNav as HTMLElement).getByText('Dashboard');
        fireEvent.click(dashboardButton);
        expect(mockNavigate).toHaveBeenCalledWith('/dashboard');
    });

    it('opens and closes mobile menu', () => {
        render(
            <MemoryRouter>
                <UserCard profile={mockProfile} onLogout={mockOnLogout} />
            </MemoryRouter>
        );

        const buttons = screen.getAllByRole('button');
        const toggleButton = buttons.find(b => b.classList.contains('show-on-mobile'));
        
        expect(toggleButton).toBeDefined();
        
        // Mobile menu should not be in the DOM initially
        expect(screen.queryByText('Menu')).not.toBeInTheDocument();

        // Open menu
        fireEvent.click(toggleButton!);
        expect(screen.getByText('Menu')).toBeInTheDocument();

        // Close menu with X button
        const drawer = document.querySelector('.drawer-content');
        const closeButton = within(drawer as HTMLElement).getAllByRole('button').find(b => b.querySelector('svg')?.classList.contains('lucide-x'));
        
        if (closeButton) {
            fireEvent.click(closeButton);
            expect(screen.queryByText('Menu')).not.toBeInTheDocument();
        }
    });

    it('closes mobile menu when backdrop is clicked', () => {
        render(
            <MemoryRouter>
                <UserCard profile={mockProfile} onLogout={mockOnLogout} />
            </MemoryRouter>
        );

        const toggleButton = screen.getAllByRole('button').find(b => b.classList.contains('show-on-mobile'));
        fireEvent.click(toggleButton!);
        
        const backdrop = document.querySelector('.drawer-backdrop');
        expect(backdrop).toBeInTheDocument();
        
        fireEvent.click(backdrop!);
        expect(screen.queryByText('Menu')).not.toBeInTheDocument();
    });

    it('calls onLogout when logout button is clicked in mobile menu', () => {
        render(
            <MemoryRouter>
                <UserCard profile={mockProfile} onLogout={mockOnLogout} />
            </MemoryRouter>
        );

        const buttons = screen.getAllByRole('button');
        const toggleButton = buttons.find(b => b.classList.contains('show-on-mobile'));
        
        fireEvent.click(toggleButton!);
        
        const drawer = document.querySelector('.drawer-content');
        expect(drawer).toBeInTheDocument();
        const logoutButton = within(drawer as HTMLElement).getByText('Logout');
        fireEvent.click(logoutButton);
        
        expect(mockOnLogout).toHaveBeenCalled();
    });
});
