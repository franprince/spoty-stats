import React, { useState, useEffect, useMemo, useRef } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Users, Music, History, Calendar, RefreshCcw, Download, Upload } from 'lucide-react';
import { useProfile, useTopTracks, useTopArtists, useRecentlyPlayed } from '../hooks/useSpotifyData';
import { useHistoricalStats, useHistoricalHistory } from '../hooks/useHistoricalStats';
import { TopItems } from './TopItems';
import { RecentActivity } from './RecentActivity';
import { useNavigate } from 'react-router-dom';


interface DashboardProps {
    token: string;
    onLogout: () => void;
}

type TimeRange = 'long_term' | 'medium_term' | 'short_term';

export const Dashboard: React.FC<DashboardProps> = ({ token, onLogout }) => {
    const [timeRange, setTimeRange] = useState<TimeRange>('long_term');
    const [historyLimit, setHistoryLimit] = useState(100);
    const [fromDate, setFromDate] = useState<string>('');
    const [toDate, setToDate] = useState<string>('');

    const navigate = useNavigate();
    const observerTarget = useRef<HTMLDivElement>(null);

    const { error: profileError } = useProfile(token);
    const { data: tracks, isLoading: tracksLoading } = useTopTracks(token, timeRange);
    const { data: artists, isLoading: artistsLoading } = useTopArtists(token, timeRange);
    const { data: recent, isLoading: recentLoading } = useRecentlyPlayed(token);
    const { data: dbHistory, isLoading: dbHistoryLoading, isFetching: isFetchingHistory } = useHistoricalHistory(token, historyLimit, fromDate, toDate);
    const { stats } = useHistoricalStats(token);

    useEffect(() => {
        if (profileError instanceof Error && profileError.message.includes('401')) {
            onLogout();
        }
    }, [profileError, onLogout]);

    const hasMore = useMemo(() => {
        if (!dbHistory) return false;
        // If we got fewer items than the limit, we've reached the end
        return dbHistory.length === historyLimit;
    }, [dbHistory, historyLimit]);

    // Infinite scroll observer
    useEffect(() => {
        const observer = new IntersectionObserver(
            entries => {
                if (entries[0].isIntersecting && hasMore && !isFetchingHistory) {
                    setHistoryLimit(prev => prev + 100);
                }
            },
            { threshold: 0.1 }
        );

        if (observerTarget.current && hasMore) {
            observer.observe(observerTarget.current);
        }

        return () => observer.disconnect();
    }, [isFetchingHistory, hasMore]);

    // Merge Spotify's live items with DB's historical items
    const mergedHistory = useMemo(() => {
        const spotifyItems = recent?.items || [];
        const dbItemsFormatted = (dbHistory || []).map((dbItem: any) => ({
            played_at: dbItem.played_at,
            track: {
                id: dbItem.track_id,
                name: dbItem.track_name,
                album: { images: [{ url: dbItem.album_image }] },
                artists: dbItem.artist_names.split(', ').map((name: string) => ({ name }))
            }
        }));

        const historyMap = new Map();

        // Add DB items
        dbItemsFormatted.forEach((item: any) => historyMap.set(item.played_at, item));

        // Add Spotify items (only if they match date filters if active)
        spotifyItems.forEach((item: any) => {
            const playedAt = item.played_at;
            if (fromDate && playedAt < fromDate) return;
            if (toDate && playedAt > toDate) return;
            historyMap.set(playedAt, item);
        });

        return Array.from(historyMap.values()).sort((a, b) =>
            new Date(b.played_at).getTime() - new Date(a.played_at).getTime()
        );
    }, [recent, dbHistory, fromDate, toDate]);

    const ranges = [
        { id: 'long_term', label: 'Lifetime' },
        { id: 'medium_term', label: '6 Months' },
        { id: 'short_term', label: '4 Weeks' },
    ];

    const resetFilters = () => {
        setFromDate('');
        setToDate('');
        setHistoryLimit(100);
    };

    const handleExport = async () => {
        try {
            const res = await fetch('/api/export', {
                headers: { Authorization: `Bearer ${token}` }
            });
            const data = await res.json();
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `spoty-stats-export-${new Date().toISOString().split('T')[0]}.json`;
            a.click();
            URL.revokeObjectURL(url);
        } catch (e) {
            console.error('Export failed:', e);
            alert('Export failed');
        }
    };

    const handleImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = async (e) => {
            try {
                const content = e.target?.result as string;
                const data = JSON.parse(content);
                const res = await fetch('/api/import', {
                    method: 'POST',
                    headers: { 
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${token}`
                    },
                    body: JSON.stringify(data)
                });
                const result = await res.json();
                if (res.ok) {
                    alert(`Import successful! Imported ${result.playsImported} tracks and ${result.genresImported} genres.`);
                    window.location.reload();
                } else {
                    alert(`Import failed: ${result.error}`);
                }
            } catch (err) {
                console.error('Import failed:', err);
                alert('Import failed: Invalid JSON format');
            }
        };
        reader.readAsText(file);
    };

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
                        <div className="flex-between" style={{ marginBottom: '2.5rem', alignItems: 'flex-end', flexWrap: 'wrap', gap: '1rem' }}>
                            <div className="flex-center gap-md" style={{ justifyContent: 'flex-start' }}>
                                <History className="text-[#1db954] w-7 h-7" />
                                <h2 className="text-4xl font-black text-gradient">Recent Activity</h2>
                            </div>

                            {/* Date Filter UI */}
                            <div className="flex-center gap-sm bg-white/5 p-2 rounded-xl border border-white/10">
                                <div className="flex-center gap-xs px-2 text-muted">
                                    <Calendar size={14} />
                                    <span className="text-xs font-bold uppercase tracking-wider">Filter Date:</span>
                                </div>
                                <input
                                    type="date"
                                    value={fromDate}
                                    onChange={(e) => setFromDate(e.target.value)}
                                    className="bg-transparent border-none text-white text-xs font-semibold focus:ring-0 cursor-pointer"
                                />
                                <span className="text-muted text-xs">—</span>
                                <input
                                    type="date"
                                    value={toDate}
                                    onChange={(e) => setToDate(e.target.value)}
                                    className="bg-transparent border-none text-white text-xs font-semibold focus:ring-0 cursor-pointer"
                                />
                                {(fromDate || toDate) && (
                                    <button
                                        onClick={resetFilters}
                                        className="p-1.5 hover:bg-white/10 rounded-lg text-[#1db954] transition-colors"
                                        title="Reset Filters"
                                    >
                                        <RefreshCcw size={14} />
                                    </button>
                                )}
                            </div>
                        </div>

                        {stats && (
                            <div className="glass-card flex-between" style={{ marginBottom: '2rem', padding: '1.5rem', background: 'rgba(29, 185, 84, 0.1)', border: '1px solid rgba(29, 185, 84, 0.2)', alignItems: 'center' }}>
                                <div className="flex-col gap-sm">
                                    <h3 className="text-sm font-bold text-[#1db954] uppercase tracking-wider">Local Database Status</h3>
                                    <div className="text-2xl font-black">{stats.total_plays.toLocaleString()} <span className="text-muted text-sm font-normal tracking-normal">total tracks analyzed</span></div>
                                    <p className="text-xs text-muted">Tracking exact play counts. Export for backup or import from other devices.</p>
                                </div>
                                <div className="flex-center gap-md">
                                    <button
                                        onClick={handleExport}
                                        className="flex-center gap-xs px-4 py-2 bg-white/5 hover:bg-white/10 rounded-xl transition-all border border-white/10 text-xs font-bold uppercase tracking-wider"
                                        title="Export database history to a JSON file"
                                    >
                                        <Download size={16} className="text-[#1db954]" />
                                        <span>Export</span>
                                    </button>
                                    <label className="flex-center gap-xs px-4 py-2 bg-white/5 hover:bg-white/10 rounded-xl transition-all border border-white/10 text-xs font-bold uppercase tracking-wider cursor-pointer" title="Import history from a JSON file">
                                        <Upload size={16} className="text-[#1db954]" />
                                        <span>Import</span>
                                        <input
                                            type="file"
                                            accept=".json"
                                            onChange={handleImport}
                                            style={{ display: 'none' }}
                                        />
                                    </label>
                                </div>
                            </div>
                        )}

                        {(recentLoading || dbHistoryLoading) && !mergedHistory.length ? (
                            <div className="text-center py-12">Loading history...</div>
                        ) : (
                            <div className="flex-col gap-xl">
                                <RecentActivity items={mergedHistory} />

                                {/* Intersection Target area with fixed height to prevent collapsing */}
                                <div className="py-8 min-h-[100px] flex-center">
                                    {hasMore ? (
                                        <div ref={observerTarget} className="flex-center gap-sm text-sm text-muted">
                                            {isFetchingHistory ? (
                                                <>
                                                    <RefreshCcw size={18} className="animate-spin text-[#1db954]" />
                                                    <span>Loading more history...</span>
                                                </>
                                            ) : (
                                                <span className="opacity-0">Scroll for more</span>
                                            )}
                                        </div>
                                    ) : (
                                        mergedHistory.length > 50 && (
                                            <div className="text-center text-muted text-sm opacity-50">
                                                You've reached the beginning of your history.
                                            </div>
                                        )
                                    )}
                                </div>
                            </div>
                        )}
                    </section>
                </main>


            </div>
        </div>
    );
};
