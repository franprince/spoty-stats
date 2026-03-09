import React, { useState, useEffect } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Users, Music } from 'lucide-react';
import { useProfile, useTopTracks, useTopArtists, useRecentlyPlayed } from '../hooks/useSpotifyData';
import { TopItems } from './TopItems';
import { RecentActivity } from './RecentActivity';
import { History } from 'lucide-react';
import { useHistoricalStats } from '../hooks/useHistoricalStats';
import { useNavigate } from 'react-router-dom';


interface DashboardProps {
    token: string;
    onLogout: () => void;
}

type TimeRange = 'long_term' | 'medium_term' | 'short_term';

export const Dashboard: React.FC<DashboardProps> = ({ token, onLogout }) => {
    const [timeRange, setTimeRange] = useState<TimeRange>('long_term');
    const navigate = useNavigate();

    const { error: profileError } = useProfile(token);
    const { data: tracks, isLoading: tracksLoading } = useTopTracks(token, timeRange);
    const { data: artists, isLoading: artistsLoading } = useTopArtists(token, timeRange);
    const { data: recent, isLoading: recentLoading } = useRecentlyPlayed(token);
    const { stats } = useHistoricalStats(token);

    useEffect(() => {
        if (profileError instanceof Error && profileError.message.includes('401')) {
            onLogout();
        }
    }, [profileError, onLogout]);


    const ranges = [
        { id: 'long_term', label: 'Lifetime' },
        { id: 'medium_term', label: '6 Months' },
        { id: 'short_term', label: '4 Weeks' },
    ];

    return (
        <div style={{ minHeight: '100vh', width: '100%', display: 'flex', flexDirection: 'column' }}>
            <div className="app-container" style={{ flex: 1, paddingTop: '2rem' }}>
                <div className="flex-center gap-md" style={{ marginBottom: '3rem' }}>
                    {ranges.map((range) => (
                        <button
                            key={range.id}
                            onClick={() => setTimeRange(range.id as TimeRange)}
                            className={`pill-tab ${timeRange === range.id ? 'active' : ''}`}
                        >
                            {range.label}
                        </button>
                    ))}
                </div>

                <main>
                    <div className="flex-col gap-xl">
                        <section>
                            <div className="flex-center gap-md" style={{ justifyContent: 'flex-start', marginBottom: '1.5rem' }}>
                                <Music className="text-[#1db954] w-6 h-6" />
                                <h2 className="text-3xl font-bold">Top Tracks</h2>
                            </div>
                            <AnimatePresence mode="wait">
                                {tracksLoading ? (
                                    <div key="loading-tracks" className="text-center py-12">Loading...</div>
                                ) : (
                                    <TopItems key="tracks" items={tracks?.items || []} type="tracks" />
                                )}
                            </AnimatePresence>
                        </section>

                        <section>
                            <div className="flex-center gap-md" style={{ justifyContent: 'flex-start', marginBottom: '1.5rem' }}>
                                <Users className="text-[#1db954] w-6 h-6" />
                                <h2 className="text-3xl font-bold">Top Artists</h2>
                            </div>
                            <AnimatePresence mode="wait">
                                {artistsLoading ? (
                                    <div key="loading-artists" className="text-center py-12">Loading...</div>
                                ) : (
                                    <TopItems key="artists" items={artists?.items || []} type="artists" onArtistClick={(artist) => navigate(`/artist/${artist.id}`)} />
                                )}
                            </AnimatePresence>
                        </section>
                    </div>

                    <section className="mt-16 mx-auto" style={{ width: '100%' }}>
                        <div className="flex-between" style={{ marginBottom: '2.5rem' }}>
                            <div className="flex-center gap-md" style={{ justifyContent: 'flex-start' }}>
                                <History className="text-[#1db954] w-7 h-7" />
                                <h2 className="text-4xl font-black text-gradient">Recent Activity</h2>
                            </div>
                        </div>

                        {stats && stats.total_plays > 0 && (
                            <div className="glass-card flex-col gap-sm" style={{ marginBottom: '2rem', padding: '1.5rem', background: 'rgba(29, 185, 84, 0.1)', border: '1px solid rgba(29, 185, 84, 0.2)' }}>
                                <h3 className="text-sm font-bold text-[#1db954] uppercase tracking-wider">Local Database Stats</h3>
                                <div className="text-2xl font-black">{stats.total_plays.toLocaleString()} <span className="text-muted text-sm font-normal tracking-normal">total tracks analyzed</span></div>
                                <p className="text-xs text-muted">Tracking exact play counts over the last year. Refreshing dynamically.</p>
                            </div>
                        )}
                        {recentLoading ? (
                            <div className="text-center py-12">Loading history...</div>
                        ) : (
                            <RecentActivity items={recent?.items || []} />
                        )}
                    </section>
                </main>


            </div>
        </div>
    );
};
