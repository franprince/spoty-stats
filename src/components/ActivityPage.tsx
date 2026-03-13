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

interface DBItem {
    played_at: string;
    track_id: string;
    track_name: string;
    album_image: string;
    artist_names: string;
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
        const refDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        
        const from = new Date(refDate);
        const to = new Date(refDate);

        if (rangeDays === 1) { // 1 Day
            from.setDate(refDate.getDate() - navigationOffset);
            to.setDate(refDate.getDate() - navigationOffset);
            to.setHours(23, 59, 59, 999);
        } else if (rangeDays === 7) { // 1 Week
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
            fromDate: from.toISOString(),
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
        if (!dbHistory?.items) return false;
        return dbHistory.items.length === historyLimit;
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
        const dbItemsFormatted = (dbHistory?.items || []).map((dbItem: DBItem) => ({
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
        <div className="min-h-[calc(100vh-var(--header-height))] w-full flex flex-col">
            <main className="app-container flex-1 py-8 px-4 md:px-12">
                <section className="mx-auto w-full">
                    <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
                        <div className="flex items-center gap-4">
                            <History className="text-[#1db954] w-10 h-10" />
                            <h2 className="text-4xl md:text-5xl font-black tracking-tighter uppercase italic bg-linear-to-r from-white to-white/40 bg-clip-text text-transparent">
                                Activity & Insights
                            </h2>
                        </div>
                    </div>

                    <div className="flex flex-col gap-12">
                        {/* Graphs Row */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                            <div className="glass-card p-6 min-h-[400px]">
                                {activityData && <ActivityRhythmGraph data={activityData} />}
                            </div>
                            <div className="glass-card p-6 min-h-[400px]">
                                {timelineData && (
                                    <DailyTimelineGraph 
                                        data={timelineData} 
                                        date={timelineDate} 
                                        onDateChange={setTimelineDate} 
                                    />
                                )}
                            </div>
                        </div>

                        {stats && (
                            <div className="p-6 md:p-8 rounded-3xl bg-[#1db954]/5 border border-[#1db954]/20 flex flex-col md:flex-row items-center justify-between gap-6">
                                <div className="flex flex-col gap-2 text-center md:text-left">
                                    <h3 className="text-xs font-black text-[#1db954] uppercase tracking-widest">Local Database Status</h3>
                                    <div className="text-2xl md:text-3xl font-black">
                                        {stats.total_plays.toLocaleString()} 
                                        <span className="text-[#a1a1aa] text-sm font-bold tracking-normal italic ml-2">TRACKS ANALYZED</span>
                                    </div>
                                    <p className="text-xs text-[#a1a1aa] font-medium max-w-md">
                                        Tracking exact play counts. Export for backup or import from other devices to sync your history.
                                    </p>
                                </div>
                                <div className="flex items-center gap-4 w-full md:w-auto">
                                    <button
                                        onClick={handleExport}
                                        className="flex-1 md:flex-none flex items-center justify-center gap-2 px-6 py-3 bg-white/5 hover:bg-white/10 rounded-2xl transition-all border border-white/10 text-[10px] font-black uppercase tracking-widest"
                                        title="Export database history to a JSON file"
                                    >
                                        <Download size={16} className="text-[#1db954]" />
                                        <span>Export</span>
                                    </button>
                                    <label className="flex-1 md:flex-none flex items-center justify-center gap-2 px-6 py-3 bg-white/5 hover:bg-white/10 rounded-2xl transition-all border border-white/10 text-[10px] font-black uppercase tracking-widest cursor-pointer" title="Import history from a JSON file">
                                        <Upload size={16} className="text-[#1db954]" />
                                        <span>Import</span>
                                        <input
                                            type="file"
                                            accept=".json"
                                            onChange={handleImport}
                                            className="hidden"
                                        />
                                    </label>
                                </div>
                            </div>
                        )}

                        <div className="flex flex-col gap-8">
                            <div className="flex flex-col gap-6 pt-12 border-t border-white/5">
                                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                                    <h3 className="text-3xl font-black tracking-tighter uppercase italic">Listening History</h3>
                                    
                                    <div className="flex flex-wrap items-center gap-4">
                                        <div className="p-1.5 bg-black/40 backdrop-blur-md rounded-2xl border border-white/5 flex gap-1">
                                            {uniqueRanges.map(range => (
                                                <button
                                                    key={range.label}
                                                    onClick={() => handleRangeChange(range.value)}
                                                    className={`px-4 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${activeRange === range.label ? 'bg-[#1db954] text-black shadow-lg shadow-[#1db954]/20' : 'text-[#a1a1aa] hover:text-white hover:bg-white/5'}`}
                                                >
                                                    {range.label}
                                                </button>
                                            ))}
                                        </div>

                                        {rangeDays !== 0 && (
                                            <div className="p-1 px-2.5 bg-black/40 backdrop-blur-md rounded-2xl border border-white/5 flex items-center gap-4 h-[42px]">
                                                <button 
                                                    onClick={() => navigateTime('prev')}
                                                    className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10 transition-all active:scale-90"
                                                    title="Previous Period"
                                                >
                                                    <ChevronLeft size={16} strokeWidth={3} />
                                                </button>
                                                
                                                <div className="flex flex-col items-center min-w-[120px]">
                                                    <span className="text-[8px] font-black text-[#a1a1aa]/50 uppercase tracking-[0.2em] leading-none mb-1">
                                                        VIEWING PERIOD
                                                    </span>
                                                    <span className="text-[10px] font-black text-white uppercase tracking-widest leading-none truncate max-w-[150px]">
                                                        {formatRangeLabel()}
                                                    </span>
                                                </div>

                                                <button 
                                                    onClick={() => navigateTime('next')}
                                                    disabled={navigationOffset === 0}
                                                    className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10 transition-all active:scale-90 disabled:opacity-20 disabled:cursor-not-allowed"
                                                    title="Next Period"
                                                >
                                                    <ChevronRight size={16} strokeWidth={3} />
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {(recentLoading || dbHistoryLoading) && !mergedHistory.length ? (
                                <div className="flex flex-col items-center justify-center py-24 gap-4">
                                    <RefreshCcw size={40} className="animate-spin text-[#1db954]" />
                                    <p className="font-black text-[#a1a1aa] uppercase tracking-[0.3em] italic text-sm">Loading activity history...</p>
                                </div>
                            ) : (
                                <>
                                    <RecentActivity items={mergedHistory} />
                                    
                                    <div className="py-12 flex justify-center">
                                        {hasMore ? (
                                            <div ref={observerTarget} className="flex flex-col items-center gap-4">
                                                {isFetchingHistory ? (
                                                    <div className="flex items-center gap-3 px-6 py-3 rounded-2xl bg-white/5 border border-white/10">
                                                        <RefreshCcw size={18} className="animate-spin text-[#1db954]" />
                                                        <span className="text-[10px] font-black uppercase tracking-widest">Loading more tracks...</span>
                                                    </div>
                                                ) : (
                                                    <div className="w-1.5 h-1.5 rounded-full bg-white/20 animate-bounce" />
                                                )}
                                            </div>
                                        ) : (
                                            mergedHistory.length > 50 && (
                                                <div className="text-[10px] font-black text-[#a1a1aa] uppercase tracking-[0.4em] opacity-40 italic">
                                                    End of tracked activity
                                                </div>
                                            )
                                        )}
                                    </div>
                                </>
                            )}
                        </div>
                    </div>
                </section>
            </main>

            {/* Floating Action Button */}
            <button
                onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                className="fixed bottom-8 right-8 w-14 h-14 rounded-full bg-[#1db954] text-black shadow-2xl shadow-[#1db954]/40 flex items-center justify-center hover:scale-110 active:scale-95 transition-all z-50 group"
                title="Scroll to Top"
            >
                <ChevronLeft size={28} className="rotate-90 group-hover:-translate-y-1 transition-transform" strokeWidth={3} />
            </button>
        </div>
    );
};
