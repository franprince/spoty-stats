import React, { useState, useEffect, useRef } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Users, Music, ChevronLeft, ChevronRight } from 'lucide-react';
import { useProfile, useTopTracks, useTopArtists } from '../hooks/useSpotifyData';
import { TopItems, type TopItemsHandle } from './TopItems';
import { useNavigate } from 'react-router-dom';

interface DashboardProps {
    token: string;
    onLogout: () => void;
}

type TimeRange = 'long_term' | 'medium_term' | 'short_term';

export const Dashboard: React.FC<DashboardProps> = ({ token, onLogout }) => {
    const [timeRange, setTimeRange] = useState<TimeRange>('long_term');
    const navigate = useNavigate();

    const tracksRef = useRef<TopItemsHandle>(null);
    const artistsRef = useRef<TopItemsHandle>(null);

    const { error: profileError } = useProfile(token);
    const { data: tracks, isLoading: tracksLoading } = useTopTracks(token, timeRange);
    const { data: artists, isLoading: artistsLoading } = useTopArtists(token, timeRange);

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
                            <div className="flex-between" style={{ marginBottom: '1.5rem' }}>
                                <div className="flex-center gap-md" style={{ justifyContent: 'flex-start' }}>
                                    <Music className="text-[#1db954] w-6 h-6" />
                                    <h2 className="text-3xl font-bold">Top Tracks</h2>
                                </div>
                                <div className="flex-between gap-sm hide-on-mobile">
                                    <button onClick={() => tracksRef.current?.scrollLeft()} className="scroll-btn" style={{ width: '36px', height: '36px' }}>
                                        <ChevronLeft size={20} className="text-white" />
                                    </button>
                                    <button onClick={() => tracksRef.current?.scrollRight()} className="scroll-btn" style={{ width: '36px', height: '36px' }}>
                                        <ChevronRight size={20} className="text-white" />
                                    </button>
                                </div>
                            </div>
                            <AnimatePresence mode="wait">
                                {tracksLoading ? (
                                    <div key="loading-tracks" className="text-center py-12">Loading...</div>
                                ) : (
                                    <TopItems key="tracks" ref={tracksRef} items={tracks?.items || []} type="tracks" />
                                )}
                            </AnimatePresence>
                        </section>

                        <section>
                            <div className="flex-between" style={{ marginBottom: '1.5rem' }}>
                                <div className="flex-center gap-md" style={{ justifyContent: 'flex-start' }}>
                                    <Users className="text-[#1db954] w-6 h-6" />
                                    <h2 className="text-3xl font-bold">Top Artists</h2>
                                </div>
                                <div className="flex-between gap-sm hide-on-mobile">
                                    <button onClick={() => artistsRef.current?.scrollLeft()} className="scroll-btn" style={{ width: '36px', height: '36px' }}>
                                        <ChevronLeft size={20} className="text-white" />
                                    </button>
                                    <button onClick={() => artistsRef.current?.scrollRight()} className="scroll-btn" style={{ width: '36px', height: '36px' }}>
                                        <ChevronRight size={20} className="text-white" />
                                    </button>
                                </div>
                            </div>
                            <AnimatePresence mode="wait">
                                {artistsLoading ? (
                                    <div key="loading-artists" className="text-center py-12">Loading...</div>
                                ) : (
                                    <TopItems key="artists" ref={artistsRef} items={artists?.items || []} type="artists" onArtistClick={(artist) => navigate(`/artist/${artist.id}`)} />
                                )}
                            </AnimatePresence>
                        </section>
                    </div>
                </main>
            </div>
        </div>
    );
};
