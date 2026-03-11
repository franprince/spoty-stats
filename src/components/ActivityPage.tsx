import React, { useState, useEffect, useMemo, useRef } from 'react';
import { History, RefreshCcw, Download, Upload, ChevronLeft, ChevronRight } from 'lucide-react';
import { useRecentlyPlayed } from '../hooks/useSpotifyData';
import { useHistoricalStats, useHistoricalHistory, useActivityStats, useStopStats, useDailyTimeline } from '../hooks/useHistoricalStats';
import { RecentActivity } from './RecentActivity';
import { ActivityRhythmGraph } from './ActivityRhythmGraph';
import { DailyTimelineGraph } from './DailyTimelineGraph';

interface ActivityPageProps {
    token: string;
}

export const ActivityPage: React.FC<ActivityPageProps> = ({ token }) => {
    const [historyLimit, setHistoryLimit] = useState(100);
    const [rangeDays, setRangeDays] = useState<number>(0); // 0 = Lifetime, 1 = 1D, etc.
    const [navigationOffset, setNavigationOffset] = useState(0); // 0 = current, 1 = previous, etc.
    const [timelineDate, setTimelineDate] = useState(new Date().toISOString().split('T')[0]);

    // Calculate fromDate and toDate based on navigationOffset and rangeDays
    const { fromDate, toDate } = useMemo(() => {
        if (!rangeDays) return { fromDate: '', toDate: '' };
        
        const now = new Date();
        // Create a ref date at 00:00:00 local time
        const refDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        
        const from = new Date(refDate);
        const to = new Date(refDate);

        if (rangeDays === 1) { // 1 Day
            from.setDate(refDate.getDate() - navigationOffset);
            to.setDate(refDate.getDate() - navigationOffset);
            to.setHours(23, 59, 59, 999);
        } else if (rangeDays === 7) { // 1 Week
            // Start of current week (Monday)
            const day = refDate.getDay();
            const diff = refDate.getDate() - day + (day === 0 ? -6 : 1);
            from.setDate(diff - (7 * navigationOffset));
            to.setDate(from.getDate() + 6);
            to.setHours(23, 59, 59, 999);
        } else if (rangeDays === 30) { // 1 Month
            from.setFullYear(refDate.getFullYear(), refDate.getMonth() - navigationOffset, 1);
            to.setFullYear(from.getFullYear(), from.getMonth() + 1, 0);
            to.setHours(23, 59, 59, 999);
        } else if (rangeDays === 365) { // 1 Year
            from.setFullYear(refDate.getFullYear() - navigationOffset, 0, 1);
            to.setFullYear(from.getFullYear(), 11, 31);
            to.setHours(23, 59, 59, 999);
        } else {
            return { fromDate: '', toDate: '' };
        }

        return {
            fromDate: from.toISOString(), // Keep full ISO for better precision
            toDate: to.toISOString()
        };
    }, [rangeDays, navigationOffset]);



    const observerTarget = useRef<HTMLDivElement>(null);

    const { data: recent, isLoading: recentLoading } = useRecentlyPlayed(token);
    const { data: dbHistory, isLoading: dbHistoryLoading, isFetching: isFetchingHistory } = useHistoricalHistory(token, historyLimit, fromDate, toDate);
    const { stats } = useHistoricalStats(token);
    const { data: activityData } = useActivityStats(token);
    useStopStats(token); 
    const { data: timelineData } = useDailyTimeline(token, timelineDate);

    const hasMore = useMemo(() => {
        if (!dbHistory) return false;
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
        dbItemsFormatted.forEach((item: any) => historyMap.set(item.played_at, item));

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

    const uniqueRanges = [
        { label: '1D', value: 1 },
        { label: '1W', value: 7 },
        { label: '1M', value: 30 },
        { label: '1Y', value: 365 },
        { label: 'Lifetime', value: 0 },
    ];



    const formatRangeLabel = () => {
        if (rangeDays === 0) return 'Lifetime';
        const from = new Date(fromDate);
        if (rangeDays === 1) {
            return navigationOffset === 0 ? 'Today' : navigationOffset === 1 ? 'Yesterday' : from.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
        }
        if (rangeDays === 7) {
            const to = new Date(toDate);
            return `${from.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} - ${to.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
        }
        if (rangeDays === 30) {
            return from.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
        }
        if (rangeDays === 365) {
            return from.getFullYear().toString();
        }
        return 'Custom';
    };

    const handleRangeChange = (days: number) => {
        setRangeDays(days);
        setNavigationOffset(0);
        setHistoryLimit(100);
    };

    const navigateTime = (direction: 'prev' | 'next') => {
        setNavigationOffset(prev => direction === 'prev' ? prev + 1 : Math.max(0, prev - 1));
        setHistoryLimit(100);
    };

    const activeRange = useMemo(() => {
        const match = uniqueRanges.find(r => r.value === rangeDays);
        return match ? match.label : 'Custom';
    }, [rangeDays]);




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
        <div className="app-container">
            <main>
                <section className="mx-auto" style={{ width: '100%' }}>
                    <div className="flex-between" style={{ marginBottom: '2.5rem', alignItems: 'flex-end', flexWrap: 'wrap', gap: '1rem' }}>
                        <div className="flex-center gap-md" style={{ justifyContent: 'flex-start' }}>
                            <History className="text-[#1db954] w-7 h-7" />
                            <h2 className="text-4xl font-black text-gradient">Activity & Insights</h2>
                        </div>
                    </div>

                    <div className="flex flex-col gap-lg">
                        {/* Graphs Row */}
                        <div className="grid-cols-auto">
                            {activityData && <ActivityRhythmGraph data={activityData} />}
                            {timelineData && (
                                <DailyTimelineGraph 
                                    data={timelineData} 
                                    date={timelineDate} 
                                    onDateChange={setTimelineDate} 
                                />
                            )}
                        </div>

                        {stats && (
                            <div className="glass-card flex-between mobile-stack" style={{ padding: '1.5rem', background: 'rgba(29, 185, 84, 0.1)', border: '1px solid rgba(29, 185, 84, 0.2)', alignItems: 'center', gap: '1rem' }}>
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
                            <div className="text-center py-12">Loading activity history...</div>
                        ) : (
                            <div className="flex flex-col gap-xl">
                                <div className="flex flex-col gap-md mb-4 mt-8 border-b border-white/5 pb-8">
                                    <h3 className="text-2xl font-black">Listening History</h3>
                                    
                                    <div className="range-container">
                                        <div className="range-switcher">
                                            {uniqueRanges.map(range => (
                                                <button
                                                    key={range.label}
                                                    onClick={() => handleRangeChange(range.value)}
                                                    className={`range-btn ${activeRange === range.label ? 'active' : ''}`}
                                                >
                                                    {range.label}
                                                </button>
                                            ))}
                                        </div>

                                            {rangeDays !== 0 && (
                                                <div className="range-switcher" style={{ padding: '0.2rem 0.6rem', border: '1px solid rgba(255,255,255,0.05)', background: 'rgba(255,255,255,0.03)', borderRadius: '999px' }}>
                                                    <div className="flex items-center gap-md px-1">
                                                        <button 
                                                            onClick={() => navigateTime('prev')}
                                                            className="hover:text-white transition-all active:scale-90"
                                                            style={{ background: 'transparent', border: 'none', color: '#fff', padding: '0.25rem', cursor: 'pointer', display: 'flex' }}
                                                            title="Previous Period"
                                                        >
                                                            <ChevronLeft size={16} strokeWidth={2.5} />
                                                        </button>
                                                        
                                                        <div className="flex flex-col items-center min-w-[100px] select-none">
                                                            <span style={{ fontSize: '9px', fontWeight: 800, color: 'rgba(255,255,255,0.2)', textTransform: 'uppercase', letterSpacing: '0.1em', lineHeight: 1, marginBottom: '2px' }}>
                                                                Viewing Period
                                                            </span>
                                                            <span style={{ fontSize: '11px', fontWeight: 800, color: 'rgba(255,255,255,0.8)', textTransform: 'uppercase', letterSpacing: '0.05em', lineHeight: 1 }}>
                                                                {formatRangeLabel()}
                                                            </span>
                                                        </div>

                                                        <button 
                                                            onClick={() => navigateTime('next')}
                                                            disabled={navigationOffset === 0}
                                                            className="hover:text-white transition-all active:scale-90 disabled:opacity-20 disabled:cursor-not-allowed"
                                                            style={{ background: 'transparent', border: 'none', color: '#fff', padding: '0.25rem', cursor: 'pointer', display: 'flex' }}
                                                            title="Next Period"
                                                        >
                                                            <ChevronRight size={16} strokeWidth={2.5} />
                                                        </button>
                                                    </div>
                                                </div>
                                            )}
                                    </div>
                                </div>

                                <RecentActivity items={mergedHistory} />
                                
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
                                                You've reached the end of your tracked activity.
                                            </div>
                                        )
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                </section>
            </main>

            {/* Floating Navigation */}
            <div className="floating-action">
                <button
                    onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                    className="scroll-btn"
                    title="Scroll to Top"
                >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="m18 15-6-6-6 6" />
                    </svg>
                </button>
            </div>
        </div>
    );
};
