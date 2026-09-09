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
    const { data: tracks, isLoading: tracksLoading, isError: tracksError } = useTopTracks(token, timeRange);
    const { data: artists, isLoading: artistsLoading, isError: artistsError } = useTopArtists(token, timeRange);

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
        <div className="min-h-[calc(100vh-var(--header-height))] w-full flex flex-col">
            <div className="app-container flex-1 pt-8 px-4 md:px-12">
                <div className="flex items-center justify-center gap-4 mb-12">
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
                    <div className="flex flex-col gap-12 md:gap-24">
                        <section>
                            <div className="flex items-center justify-between mb-6 relative z-30">
                                <div className="flex items-center gap-4">
                                    <Music className="text-[#1db954] w-8 h-8" />
                                    <h2 className="text-3xl md:text-4xl font-black tracking-tighter uppercase italic">Top Tracks</h2>
                                </div>
                                <div className="hidden md:flex items-center gap-3">
                                    <button 
                                        onClick={() => tracksRef.current?.scrollLeft()} 
                                        className="w-10 h-10 rounded-full bg-white/5 flex items-center justify-center hover:bg-white/10 transition-colors"
                                    >
                                        <ChevronLeft size={20} className="text-white" />
                                    </button>
                                    <button 
                                        onClick={() => tracksRef.current?.scrollRight()} 
                                        className="w-10 h-10 rounded-full bg-white/5 flex items-center justify-center hover:bg-white/10 transition-colors"
                                    >
                                        <ChevronRight size={20} className="text-white" />
                                    </button>
                                </div>
                            </div>
                            <AnimatePresence mode="wait">
                                {tracksLoading ? (
                                    <div key="loading-tracks" className="flex items-center justify-center py-24 italic font-bold text-[#a1a1aa]">Loading tracks...</div>
                                ) : tracksError && !tracks ? (
                                    <div key="error-tracks" className="flex flex-col items-center justify-center py-24 gap-4">
                                        <p className="italic font-bold text-red-500/60 text-center px-4">Unable to load top tracks. <br/> Local history might be insufficient or API is unavailable.</p>
                                    </div>
                                ) : (
                                    <TopItems key="tracks" ref={tracksRef} items={tracks?.items || []} type="tracks" />
                                )}
                            </AnimatePresence>
                        </section>

                        <section>
                            <div className="flex items-center justify-between mb-6 relative z-30">
                                <div className="flex items-center gap-4">
                                    <Users className="text-[#1db954] w-8 h-8" />
                                    <h2 className="text-3xl md:text-4xl font-black tracking-tighter uppercase italic">Top Artists</h2>
                                </div>
                                <div className="hidden md:flex items-center gap-3">
                                    <button 
                                        onClick={() => artistsRef.current?.scrollLeft()} 
                                        className="w-10 h-10 rounded-full bg-white/5 flex items-center justify-center hover:bg-white/10 transition-colors"
                                    >
                                        <ChevronLeft size={20} className="text-white" />
                                    </button>
                                    <button 
                                        onClick={() => artistsRef.current?.scrollRight()} 
                                        className="w-10 h-10 rounded-full bg-white/5 flex items-center justify-center hover:bg-white/10 transition-colors"
                                    >
                                        <ChevronRight size={20} className="text-white" />
                                    </button>
                                </div>
                            </div>
                            <AnimatePresence mode="wait">
                                {artistsLoading ? (
                                    <div key="loading-artists" className="flex items-center justify-center py-24 italic font-bold text-[#a1a1aa]">Loading artists...</div>
                                ) : artistsError && !artists ? (
                                    <div key="error-artists" className="flex flex-col items-center justify-center py-24 gap-4">
                                        <p className="italic font-bold text-red-500/60 text-center px-4">Unable to load top artists. <br/> Local history might be insufficient or API is unavailable.</p>
                                    </div>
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
