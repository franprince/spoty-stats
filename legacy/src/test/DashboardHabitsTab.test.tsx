/**
 * @vitest-environment jsdom
 */
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { DashboardHabitsTab } from '../components/DashboardHabitsTab';

// Mocking Recharts since it requires DOM measurements unavailable in JSDOM
vi.mock('recharts', () => ({
    ResponsiveContainer: ({ children }: any) => <div>{children}</div>,
    BarChart: ({ children }: any) => <div>{children}</div>,
    Bar: () => <div />,
    XAxis: () => <div />,
    Tooltip: () => <div />,
}));

describe('DashboardHabitsTab', () => {
    const mockStats = {
        skip_ratio: { ratio: 0.15, skips: 15 },
        streaks: { current: 5, longest: 12 },
        loyalty: { top_5_percentage: 0.8 },
        time_of_day_vibe: {
            Morning: { artist: 'Morning Artist', count: 10 },
            Afternoon: { artist: 'Afternoon Artist', count: 20 },
            Evening: { artist: 'Evening Artist', count: 30 },
            Night: { artist: 'Night Artist', count: 40 },
        },
        personas: {
            Weekday: { artist: 'Weekday Artist', count: 50 },
            Weekend: { artist: 'Weekend Artist', count: 60 },
        },
        new_discoveries: [
            { month: '2023-01', discoveries: 5 },
        ],
        forgotten_favorites: [
            { track_name: 'Forgotten Track', artist_names: 'Forgotten Artist', play_count: 100, album_image: '' }
        ],
        one_hit_wonders: [
            { artist_names: 'One Hit Artist', track_name: 'The Hit', play_count: 50 }
        ],
        // New stats:
        binge_sessions: { total_duration_ms: 7200000, tracks_played: 25 }, // 2 hours
        peak_activity: { day_of_week: 1, hour_of_day: 15, play_count: 500 }, // Monday 3 PM
        repeat_offender: [
            { track_name: 'Obsession Track', artist_names: 'Obsession Artist', daily_plays: 42, album_image: '' }
        ],
        album_purist: { purist_ratio: 0.45 },
        genre_hopping: 3.5,
        obscurity: { obscurity_ratio: 0.25 },
        seasonal: {
            Winter: { artist: 'Winter Artist', count: 100 },
            Spring: { artist: 'Spring Artist', count: 110 },
            Summer: { artist: 'Summer Artist', count: 120 },
            Autumn: { artist: 'Autumn Artist', count: 130 },
        }
    };

    it('renders loading state when stats are null', () => {
        render(<DashboardHabitsTab stats={null} lastCalculated="2023-01-01T00:00:00.000Z" />);
        expect(screen.getByText('Loading advanced stats...')).toBeDefined();
    });

    it('renders all new habit statistics correctly', () => {
        render(<DashboardHabitsTab stats={mockStats} lastCalculated="2023-01-01T00:00:00.000Z" />);
        
        // 1. Skip Ratio
        expect(screen.getByText('15.0%')).toBeDefined();
        
        // 2. Streaks
        expect(screen.getByText('5 Days')).toBeDefined();
        
        // 3. Album Purist
        expect(screen.getByText('45%')).toBeDefined();
        
        // 4. Obscurity Score
        expect(screen.getByText('25.0%')).toBeDefined();
        
        // 5. Loyalty vs Exploration
        expect(screen.getByText('80.0%')).toBeDefined(); // Top 5
        expect(screen.getByText('20.0%')).toBeDefined(); // Everyone Else
        
        // 6. Binge Sessions
        expect(screen.getByText('2h 0m')).toBeDefined();
        expect(screen.getByText('25')).toBeDefined(); // tracks played
        
        // 7. Time of Day Vibe
        expect(screen.getByText('Morning Artist')).toBeDefined();
        expect(screen.getByText('Night Artist')).toBeDefined();
        
        // 8. Seasonal Soundtracks
        expect(screen.getByText('Winter Artist')).toBeDefined();
        expect(screen.getByText('Summer Artist')).toBeDefined();
        
        // 9. Peak Activity
        expect(screen.getByText('Monday')).toBeDefined();
        expect(screen.getByText('at 3 PM')).toBeDefined();
        expect(screen.getByText(/Highest volume with 500 recorded plays/)).toBeDefined();
        
        // 10. Genre Hopping
        expect(screen.getByText('3.5')).toBeDefined();
        
        // 11. Repeat Offenders
        expect(screen.getByText('Obsession Track')).toBeDefined();
        expect(screen.getByText('42')).toBeDefined(); // daily plays
        
        // 12. One Hit Wonders
        expect(screen.getByText('One Hit Artist')).toBeDefined();
        expect(screen.getByText('Song: The Hit')).toBeDefined();
    });
});
