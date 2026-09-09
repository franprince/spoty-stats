/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { expect, test, describe, vi } from 'vitest';
import { WeeklyPodium } from '../WeeklyPodium';
import '@testing-library/jest-dom';

// Mock framer-motion
vi.mock('framer-motion', () => ({
    motion: {
        div: ({ children, className, style, ...props }: any) => <div className={className} style={style} {...props}>{children}</div>,
        span: ({ children, className, ...props }: any) => <span className={className} {...props}>{children}</span>,
    },
    AnimatePresence: ({ children }: any) => <>{children}</>,
}));

describe('WeeklyPodium', () => {
    const mockEntries = [
        {
            track_id: '1',
            track_name: 'Track 1',
            artist_names: 'Artist 1',
            album_image: 'image1.jpg',
            win_count: 5,
            total_plays: 100
        },
        {
            track_id: '2',
            track_name: 'Track 2',
            artist_names: 'Artist 2',
            album_image: 'image2.jpg',
            win_count: 3,
            total_plays: 60
        },
        {
            track_id: '3',
            track_name: 'Track 3',
            artist_names: 'Artist 3',
            album_image: 'image3.jpg',
            win_count: 2,
            total_plays: 40
        },
        {
            track_id: '4',
            track_name: 'Track 4',
            artist_names: 'Artist 4',
            album_image: 'image4.jpg',
            win_count: 1,
            total_plays: 20
        }
    ];

    test('renders top three entries with wins and plays', () => {
        render(<WeeklyPodium entries={mockEntries} />);

        // Check top entry
        expect(screen.getByText('Track 1')).toBeInTheDocument();
        expect(screen.getAllByText('5')).toHaveLength(1); // Win count
        expect(screen.getByText('100')).toBeInTheDocument(); // Total plays
        expect(screen.getAllByText(/Weekly Wins/i)).toHaveLength(3);
        expect(screen.getAllByText(/Total Plays/i)).toHaveLength(3);
    });

    test('renders other entries in the list', () => {
        render(<WeeklyPodium entries={mockEntries} />);

        expect(screen.getByText('Track 4')).toBeInTheDocument();
        expect(screen.getByText('Artist 4')).toBeInTheDocument();
        
        // Track 4 wins and plays in the list
        expect(screen.getByText('1')).toBeInTheDocument();
        expect(screen.getByText('20')).toBeInTheDocument();
        
        expect(screen.getAllByText(/Wins/i).length).toBeGreaterThan(0);
        expect(screen.getAllByText(/Plays/i).length).toBeGreaterThan(0);
    });

    test('returns null when no entries', () => {
        const { container } = render(<WeeklyPodium entries={[]} />);
        expect(container.firstChild).toBeNull();
    });
});
