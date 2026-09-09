import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
    Trophy,
    Clock,
    Calendar,
    TrendingUp,
    Sparkles,
    ChevronRight,
    Play,
    Pause,
    SkipForward,
    User,
    Award,
    Music,
    Globe,
    RefreshCw
} from 'lucide-react';
import {
    BarChart,
    Bar,
    XAxis,
    YAxis,
    Tooltip,
    ResponsiveContainer,
    Cell,
    AreaChart,
    Area,
    PieChart,
    Pie
} from 'recharts';
import { useNavigate } from 'react-router-dom';
import { useSettings, useTopTrackRace, useWeeklyTopTrack, useWeeklyPodium, useActivityStats, useDailyTimeline, useDashboardStats, useRefreshDashboardStats } from '../hooks/useHistoricalStats';
import { DashboardHabitsTab } from './DashboardHabitsTab';
import { TopTrackRaceChart } from './TopTrackRaceChart';
import { WeeklyTopTrackChart } from './WeeklyTopTrackChart';
import { WeeklyPodium } from './WeeklyPodium';
import { ActivityRhythmGraph } from './ActivityRhythmGraph';
import { DailyTimelineGraph } from './DailyTimelineGraph';

interface StatsPageProps {
    token: string;
}

const API_BASE = import.meta.env.DEV ? '/api' : '/api';

interface StatsSummary {
    total_plays: number;
    total_ms: number;
    unique_artists: number;
    unique_tracks: number;
    first_play?: string;
    last_play?: string;
}

interface TopItem {
    id: string;
    name: string;
    play_count: number;
    artist_names?: string;
    album_image?: string;
}

interface TimeAnalysis {
    monthly: { month: string; count: number }[];
    weekday: { day: string; count: number }[];
}

interface GenreData {
    name: string;
    count: number;
}

interface DiversityData {
    total_plays: number;
    unique_artists: number;
    unique_tracks: number;
    diversity_score: number;
    level: string;
}

export const StatsPage: React.FC<StatsPageProps> = ({ token }) => {
    const [view, setView] = useState<'story' | 'deep-dive'>('deep-dive');
    const [activeTab, setActiveTab] = useState<'overview' | 'trends' | 'habits'>('overview');
    const [currentStep, setCurrentStep] = useState(0);
    const [isPlaying, setIsPlaying] = useState(false);
    const [summary, setSummary] = useState<StatsSummary | null>(null);
    const [topArtists, setTopArtists] = useState<TopItem[]>([]);
    const [topTracks, setTopTracks] = useState<TopItem[]>([]);
    const [topAlbums, setTopAlbums] = useState<TopItem[]>([]);
    const [genres, setGenres] = useState<GenreData[]>([]);
    const [diversity, setDiversity] = useState<DiversityData | null>(null);
    const [timeData, setTimeData] = useState<TimeAnalysis | null>(null);
    const [timelineDate, setTimelineDate] = useState(new Date().toISOString().split('T')[0]);
    const { settings } = useSettings(token);

    const getTimezoneOffset = (tzName: string) => {
        try {
            const parts = new Intl.DateTimeFormat('en-US', {
                timeZone: tzName,
                timeZoneName: 'longOffset'
            }).formatToParts(new Date());

            const offsetPart = parts.find(p => p.type === 'timeZoneName')?.value;
            if (!offsetPart) return '+00:00';

            const match = offsetPart.match(/[+-]\d+/);
            const hours = match ? match[0] : '+00';
            return `${hours}:00`;
        } catch {
            return '+00:00';
        }
    };

    const tzOffset = getTimezoneOffset(settings.timezone || 'UTC');
    const { data: raceData, isLoading: raceLoading } = useTopTrackRace(token, tzOffset);
    const { data: weeklyData, isLoading: weeklyLoading } = useWeeklyTopTrack(token, tzOffset);
    const { data: podiumData, isLoading: podiumLoading } = useWeeklyPodium(token, tzOffset);
    const { data: activityData } = useActivityStats(token);
    const { data: timelineData } = useDailyTimeline(token, timelineDate);
    const { data: dashboardData } = useDashboardStats(token, tzOffset);
    const { mutate: refreshDashboard, isPending: isRefreshingDashboard } = useRefreshDashboardStats(token, tzOffset);

    // Premium Color Palette for Genres
    const GENRE_COLORS = [
        '#1DB954', // Spotify Green
        '#FF4B2B', // Vibrant Red
        '#FFB800', // Bright Yellow
        '#7B2FF7', // Deep Purple
        '#00D1FF', // Cyan
        '#FF00D6', // Hot Pink
        '#FF5C00', // Orange
        '#ADFF2F', // GreenYellow
        '#1ED760', // Light Green
        '#535353', // Grey for "Others"
    ];

    const processedGenres = React.useMemo(() => {
        if (!genres.length) return [];

        const sorted = [...genres].sort((a, b) => b.count - a.count);
        const top = sorted.filter(g => g.count > 2);
        const others = sorted.filter(g => g.count <= 2);

        if (others.length > 0) {
            const othersCount = others.reduce((acc, curr) => acc + curr.count, 0);
            return [...top, { name: 'Others', count: othersCount }];
        }

        return top;
    }, [genres]);

    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        // Ensure we start in deep-dive and paused on mount
        setView('deep-dive');
        setIsPlaying(false);
    }, []);

    useEffect(() => {
        const fetchData = async () => {
            try {
                const headers = { 'Authorization': `Bearer ${token}` };
                const [summaryRes, artistsRes, tracksRes, albumsRes, genresRes, diversityRes, timeRes] = await Promise.all([
                    fetch(`${API_BASE}/stats/summary`, { headers }).then(r => r.json()),
                    fetch(`${API_BASE}/stats/top-items?type=artists&limit=50`, { headers }).then(r => r.json()),
                    fetch(`${API_BASE}/stats/top-items?type=tracks&limit=50`, { headers }).then(r => r.json()),
                    fetch(`${API_BASE}/stats/top-items?type=albums&limit=50`, { headers }).then(r => r.json()),
                    fetch(`${API_BASE}/stats/genres`, { headers }).then(r => r.json()),
                    fetch(`${API_BASE}/stats/diversity`, { headers }).then(r => r.json()),
                    fetch(`${API_BASE}/stats/time-analysis?tz=${encodeURIComponent(tzOffset)}`, { headers }).then(r => r.json())
                ]);

                setSummary(summaryRes && !summaryRes.error ? summaryRes : null);
                setTopArtists(Array.isArray(artistsRes?.items) ? artistsRes.items : []);
                setTopTracks(Array.isArray(tracksRes?.items) ? tracksRes.items : []);
                setTopAlbums(Array.isArray(albumsRes?.items) ? albumsRes.items : []);
                setGenres(Array.isArray(genresRes) ? genresRes : []);
                setDiversity(diversityRes && !diversityRes.error ? diversityRes : null);
                setTimeData(timeRes && !timeRes.error ? timeRes : null);
            } catch (err) {
                console.error('Failed to fetch stats:', err);
                setError('Failed to load stats. Is the server running?');
            } finally {
                setLoading(false);
            }
        };

        fetchData();
    }, [token, tzOffset]);

    useEffect(() => {
        if (!isPlaying || view !== 'story' || loading || !summary) return;
        const timer = setTimeout(() => {
            if (currentStep < TOTAL_STEPS_INTERNAL) {
                setCurrentStep(prev => prev + 1);
            } else {
                setView('deep-dive');
            }
        }, 6000);
        return () => clearTimeout(timer);
    }, [currentStep, isPlaying, view, loading]);

    if (loading) {
        return (
            <div className="flex items-center justify-center w-full min-h-[calc(100vh-var(--header-height))]">
                <motion.div
                    animate={{ rotate: 360 }}
                    transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
                    className="text-[#1db954]"
                >
                    <Sparkles size={48} />
                </motion.div>
            </div>
        );
    }

    if (error) {
        return (
            <div className="flex flex-col items-center justify-center gap-4 w-full min-h-[calc(100vh-var(--header-height))]">
                <p className="text-[#a1a1aa] font-bold text-lg">{error}</p>
            </div>
        );
    }

    const TOTAL_STEPS_INTERNAL = 7;

    const steps = [
        // Slide 0: Intro
        {
            bg: 'bg-radial-[at_50%_50%] from-[#1db954] to-[#191414]',
            content: (
                <div className="flex flex-col gap-12 text-center items-center">
                    <motion.div
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        className="p-8 rounded-full bg-white/10 backdrop-blur-2xl"
                    >
                        <Trophy size={80} className="text-[#1db954]" />
                    </motion.div>
                    <motion.h1
                        initial={{ y: 20, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        className="text-5xl md:text-8xl font-black uppercase tracking-tighter leading-none px-4"
                    >
                        Your Spoty<br /><span className="text-[#1db954]">Wrapped</span>
                    </motion.h1>
                    <motion.p
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ delay: 0.5 }}
                        className="text-[#a1a1aa] text-xl font-bold uppercase tracking-[0.2em]"
                    >
                        Lifetime Stats Discovery
                    </motion.p>
                </div>
            )
        },
        // Slide 1: Big Numbers
        {
            bg: 'bg-linear-to-br from-[#FF4B2B] to-[#FF416C]',
            content: (
                <div className="flex flex-col gap-8 w-full max-w-[560px]">
                    <div className="flex flex-col gap-1">
                        <motion.span initial={{ x: -20 }} animate={{ x: 0 }} className="text-xs font-black uppercase tracking-widest opacity-70">Total Milestones</motion.span>
                        <h2 className="text-4xl md:text-5xl font-black tracking-tight leading-tight">You have been... busy.</h2>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                        <div className="glass-card flex flex-col gap-1 p-8">
                            <CountUp value={summary?.total_plays ?? 0} />
                            <span className="text-xs font-bold uppercase tracking-widest opacity-60">Total Streams</span>
                        </div>
                        <div className="glass-card flex flex-col gap-1 p-8">
                            <CountUp value={Math.floor((summary?.total_ms ?? 0) / 3600000)} suffix="h" />
                            <span className="text-xs font-bold uppercase tracking-widest opacity-60">Hours Listening</span>
                        </div>
                        <div className="glass-card flex flex-col gap-1 p-8">
                            <CountUp value={summary?.unique_artists ?? 0} />
                            <span className="text-xs font-bold uppercase tracking-widest opacity-60">Artists Discovered</span>
                        </div>
                        <div className="glass-card flex flex-col gap-1 p-8">
                            <CountUp value={summary?.unique_tracks ?? 0} />
                            <span className="text-xs font-bold uppercase tracking-widest opacity-60">Unique Tracks</span>
                        </div>
                    </div>
                </div>
            )
        },
        // Slide 2: Top Artist
        {
            bg: 'bg-linear-to-b from-black/20 to-[#121214]',
            content: (
                <div className="flex flex-col gap-10 text-center items-center">
                    <motion.div
                        initial={{ scale: 0.8, rotate: -10 }}
                        animate={{ scale: 1, rotate: 0 }}
                        className="relative"
                    >
                        {topArtists[0]?.album_image ? (
                            <img
                                src={topArtists[0].album_image}
                                className="w-64 h-64 md:w-80 md:h-80 rounded-3xl shadow-2xl border-4 border-white/10 object-cover"
                                alt="Top Artist"
                            />
                        ) : (
                            <div className="w-64 h-64 md:w-80 md:h-80 rounded-3xl bg-white/10 flex items-center justify-center">
                                <Trophy size={80} className="text-[#1db954]" />
                            </div>
                        )}
                        <div className="absolute -top-4 -right-4 bg-[#1db954] p-4 rounded-full shadow-lg">
                            <Trophy size={32} className="text-black" />
                        </div>
                    </motion.div>
                    <div className="flex flex-col gap-2 px-4">
                        <span className="text-sm font-black uppercase tracking-widest text-[#1db954]">Your #1 Artist</span>
                        <h2 className="text-4xl md:text-7xl font-black tracking-tighter leading-none break-words">{topArtists[0]?.name ?? '—'}</h2>
                        <p className="text-lg md:text-xl font-bold opacity-70">With {topArtists[0]?.play_count ?? 0} total plays</p>
                    </div>
                </div>
            )
        },
        // Slide 3: Top Track
        {
            bg: 'bg-linear-to-br from-[#6a11cb] to-[#2575fc]',
            content: (
                <div className="flex flex-col gap-12 w-full max-w-2xl px-6">
                    <div className="flex flex-col gap-4">
                        <h2 className="text-4xl md:text-6xl font-black tracking-tighter leading-tight italic">You couldn't stop listening to...</h2>
                    </div>
                    <div className="bg-white/10 backdrop-blur-3xl rounded-3xl p-4 flex flex-col md:flex-row items-center gap-8 shadow-2xl border border-white/20">
                        {topTracks[0]?.album_image && (
                            <img
                                src={topTracks[0].album_image}
                                className="w-48 h-48 md:w-64 md:h-64 rounded-2xl object-cover shadow-xl flex-shrink-0"
                                alt="Top Track"
                            />
                        )}
                        <div className="flex flex-col gap-4 text-center md:text-left overflow-hidden w-full">
                            <div className="flex flex-col gap-1 min-w-0">
                                <h3 className="text-2xl md:text-5xl font-black truncate leading-tight tracking-tight">{topTracks[0]?.name ?? '—'}</h3>
                                <p className="text-[#a1a1aa] text-lg md:text-2xl font-bold italic truncate opacity-80">{topTracks[0]?.artist_names ?? '—'}</p>
                            </div>
                            <div className="flex items-center justify-center md:justify-start gap-3 mt-4">
                                <span className="bg-[#1db954] text-black px-4 py-1.5 rounded-full text-lg font-black tracking-tight shadow-md">
                                    {topTracks[0]?.play_count ?? 0} PLAYS
                                </span>
                                <div className="p-2.5 rounded-full bg-white/10">
                                    <Sparkles size={24} className="text-[#1db954]" />
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )
        },
        // Slide 4: Genre Journey
        {
            bg: 'bg-linear-to-br from-[#121212] to-[#1db954]',
            content: (
                <div className="flex flex-col gap-10 w-full max-w-2xl px-6 items-center">
                    <div className="flex flex-col gap-4 text-center">
                        <h2 className="text-4xl md:text-6xl font-black tracking-tighter leading-tight italic">You've explored many worlds...</h2>
                        <p className="text-xl font-bold opacity-80 uppercase tracking-widest text-[#1db954]">Your Top Genres</p>
                    </div>
                    <div className="flex flex-wrap justify-center gap-4">
                        {genres.slice(0, 8).map((genre, i) => (
                            <motion.div
                                key={genre.name}
                                initial={{ opacity: 0, scale: 0.5 }}
                                animate={{ opacity: 1, scale: 1 }}
                                transition={{ delay: i * 0.1 }}
                                className="bg-white/10 backdrop-blur-xl px-6 py-3 rounded-full border border-white/20 text-lg md:text-2xl font-black italic shadow-lg"
                            >
                                {genre.name}
                            </motion.div>
                        ))}
                    </div>
                </div>
            )
        },
        // Slide 5: Discovery Level
        {
            bg: 'bg-linear-to-tr from-[#f59e0b] to-[#191414]',
            content: (
                <div className="flex flex-col gap-10 text-center items-center">
                    <motion.div
                        animate={{ rotate: [0, 10, -10, 0] }}
                        transition={{ repeat: Infinity, duration: 5 }}
                        className="p-10 rounded-full bg-white/10 backdrop-blur-2xl border-4 border-[#f59e0b]/30 shadow-[0_0_100px_rgba(245,158,11,0.2)]"
                    >
                        <Globe size={100} className="text-[#f59e0b]" />
                    </motion.div>
                    <div className="flex flex-col gap-2">
                        <span className="text-sm font-black uppercase tracking-[0.3em] opacity-70">Your Explorer Status</span>
                        <h2 className="text-5xl md:text-8xl font-black tracking-tighter leading-none text-[#f59e0b]">{diversity?.level ?? 'Explorer'}</h2>
                        <div className="mt-6 flex flex-col gap-1 items-center">
                            <CountUp value={diversity?.diversity_score ?? 0} suffix="%" />
                            <span className="text-xs font-bold uppercase tracking-widest opacity-60 italic">Music Diversity Index</span>
                        </div>
                    </div>
                </div>
            )
        },
        // Slide 6: Monthly Rhythm
        {
            bg: 'bg-linear-to-br from-[#09090b] to-[#1a1a1e]',
            content: (
                <div className="flex flex-col gap-10 w-full max-w-[800px] px-6">
                    <div className="flex flex-col gap-4 text-center items-center">
                        <div className="p-5 rounded-3xl bg-[#1db954]/10">
                            <Clock size={48} className="text-[#1db954]" />
                        </div>
                        <h2 className="text-4xl md:text-6xl font-black tracking-tighter leading-tight">Your Rhythm</h2>
                        <p className="text-[#a1a1aa] text-xl font-bold italic">When you tuned in the most</p>
                    </div>
                    <div className="h-[320px] min-h-[320px] w-full min-w-0 glass-card p-6">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={timeData?.monthly ?? []}>
                                <XAxis dataKey="month" hide />
                                <YAxis hide />
                                <Tooltip
                                    contentStyle={{ background: '#000', border: 'none', borderRadius: '16px', fontWeight: 900, boxShadow: '0 20px 50px rgba(0,0,0,0.5)' }}
                                    cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                                />
                                <Bar dataKey="count" radius={[8, 8, 8, 8]}>
                                    {(timeData?.monthly ?? []).map((_, index: number) => (
                                        <Cell key={`cell-${index}`} fill={index === (timeData?.monthly?.length ?? 1) - 1 ? '#1db954' : 'rgba(255,255,255,0.1)'} />
                                    ))}
                                </Bar>
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                </div>
            )
        },
        // Slide 7: Recap / CTA
        {
            bg: 'bg-radial-[at_50%_50%] from-[#1db954] to-black',
            content: (
                <div className="flex flex-col gap-12 text-center items-center">
                    <motion.div
                        animate={{ y: [0, -20, 0] }}
                        transition={{ repeat: Infinity, duration: 4 }}
                    >
                        <Sparkles size={80} className="text-white" />
                    </motion.div>
                    <div className="flex flex-col gap-4">
                        <h2 className="text-5xl md:text-7xl font-black tracking-tighter leading-none">That's your <span className="italic">story</span>.</h2>
                        <p className="text-xl md:text-2xl font-bold opacity-80 max-w-md mx-auto">Explore your full listening history in the deep dive.</p>
                    </div>
                    <motion.button
                        whileHover={{ scale: 1.05, boxShadow: '0 0 40px rgba(29, 185, 84, 0.4)' }}
                        whileTap={{ scale: 0.95 }}
                        onClick={() => setView('deep-dive')}
                        className="flex items-center gap-3 bg-white text-black px-12 py-5 rounded-full font-black text-xl uppercase tracking-widest shadow-2xl transition-all"
                    >
                        Deep Dive <ChevronRight size={24} />
                    </motion.button>
                </div>
            )
        }
    ];

    return (
        <div className="w-full min-h-[calc(100vh-var(--header-height))] bg-black">
            <AnimatePresence mode="wait">
                {view === 'story' ? (
                    <motion.div
                        key="story"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className={`w-full h-[calc(100vh-var(--header-height))] flex items-center justify-center relative ${steps[currentStep]?.bg || 'bg-black'} bg-cover bg-center transition-all duration-1000`}
                    >
                        {/* Progress Bar */}
                        <div className="absolute top-0 left-0 w-full flex gap-1 p-2 z-50">
                            {steps.map((_, i) => (
                                <div key={i} className="h-1 flex-1 bg-white/20 rounded-full overflow-hidden">
                                    {i < currentStep && <div className="h-full w-full bg-white" />}
                                    {i === currentStep && (
                                        <motion.div
                                            initial={{ x: '-100%' }}
                                            animate={{ x: isPlaying ? '0%' : '-100%' }}
                                            transition={{ duration: 6, ease: 'linear' }}
                                            className="h-full w-full bg-white"
                                        />
                                    )}
                                </div>
                            ))}
                        </div>

                        {/* Click nav zones */}
                        <div className="absolute inset-0 flex z-30">
                            <div className="flex-1 cursor-pointer" onClick={() => setCurrentStep(s => Math.max(0, s - 1))} />
                            <div className="flex-1 cursor-pointer" onClick={() => setCurrentStep(s => Math.min(TOTAL_STEPS_INTERNAL, s + 1))} />
                        </div>

                        {/* Slide content container */}
                        <AnimatePresence mode="wait">
                            <motion.div
                                key={currentStep}
                                initial={{ opacity: 0, scale: 0.92, y: 20 }}
                                animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 1.08, y: -20 }}
                                transition={{ duration: 0.8, ease: "circOut" }}
                                className="z-40 px-6 w-full flex justify-center"
                            >
                                {steps[currentStep]?.content || null}
                            </motion.div>
                        </AnimatePresence>

                        {/* Story Controls */}
                        <div className="flex items-center gap-4 absolute bottom-10 z-50">
                            <button
                                onClick={() => setIsPlaying(p => !p)}
                                className="w-14 h-14 rounded-full bg-white/10 backdrop-blur-xl flex items-center justify-center border border-white/20 hover:bg-white/20 transition-all shadow-xl"
                            >
                                {isPlaying ? <Pause size={24} /> : <Play size={24} />}
                            </button>
                            <button
                                onClick={() => setView('deep-dive')}
                                className="h-14 px-8 rounded-full bg-white/10 backdrop-blur-xl flex items-center gap-3 border border-white/20 hover:bg-white/20 transition-all font-black uppercase tracking-widest text-sm shadow-xl"
                            >
                                <SkipForward size={20} /> Skip to Stats
                            </button>
                        </div>
                    </motion.div>
                ) : (
                    <motion.div
                        key="deep-dive"
                        initial={{ opacity: 0, scale: 0.98 }}
                        animate={{ opacity: 1, scale: 1 }}
                        className="w-full max-w-[1400px] mx-auto px-6 py-12 md:py-24"
                    >
                        {/* Dashboard Header */}
                        <div className="flex flex-col md:flex-row md:items-end justify-between gap-8 mb-16">
                            <div className="flex flex-col gap-2">
                                <span className="text-[#1db954] font-black uppercase tracking-[0.3em] text-sm">Dashboard</span>
                                <h1 className="text-6xl md:text-8xl font-black tracking-tighter leading-none italic">
                                    Stats <span className="text-[#1db954]">Vault</span>
                                </h1>
                            </div>
                            <div className="flex items-center gap-4">
                                <button
                                    onClick={() => refreshDashboard() as any}
                                    disabled={isRefreshingDashboard}
                                    className="pill-tab self-start flex items-center gap-2 bg-white/10 hover:bg-white/20 disabled:opacity-50"
                                >
                                    <RefreshCw size={16} className={isRefreshingDashboard ? "animate-spin" : ""} />
                                    {isRefreshingDashboard ? 'Refreshing...' : 'Refresh Data'}
                                </button>
                                <button
                                    onClick={() => { setView('story'); setCurrentStep(0); setIsPlaying(true); }}
                                    className="pill-tab self-start flex items-center gap-2"
                                >
                                    <Play size={16} /> Replay Wrapped
                                </button>
                            </div>
                        </div>


                        
                        {/* Tabs Navigation */}
                        <div className="flex items-center gap-4 mb-10 overflow-x-auto pb-4 scrollbar-hide">
                            {['overview', 'trends', 'habits'].map(tab => (
                                <button
                                    key={tab}
                                    onClick={() => setActiveTab(tab as any)}
                                    className={`px-8 py-4 rounded-full font-black uppercase tracking-widest text-sm whitespace-nowrap transition-all ${activeTab === tab ? 'bg-[#1db954] text-black shadow-[0_0_20px_rgba(29,185,84,0.4)]' : 'bg-white/10 text-white hover:bg-white/20'}`}
                                >
                                    {tab}
                                </button>
                            ))}
                        </div>

                        {activeTab === 'overview' && (
                            <div className="flex flex-col animate-in fade-in duration-500">
                                {/* Essential Metrics Grid */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-16">
                            <StatCard label="Total Stream Time" value={Math.floor((summary?.total_ms ?? 0) / 3600000)} suffix="h" icon={<TrendingUp size={24} />} description="Lifetime hours listened" />
                            <StatCard label="Total Streams" value={summary?.total_plays} icon={<Play size={24} />} description="Total play count" />
                            <StatCard label="Unique Artists" value={summary?.unique_artists} icon={<User size={24} />} description="New voices discovered" />
                            <StatCard
                                label="Days Since First Play"
                                value={summary?.first_play && summary?.last_play
                                    ? Math.floor((new Date(summary.last_play).getTime() - new Date(summary.first_play).getTime()) / 86400000)
                                    : 0}
                                icon={<Calendar size={24} />}
                                description="Your journey duration"
                            />
                        </div>

                        {/* Hall of Fame Podium */}
                        <div className="flex flex-col gap-10 mb-24">
                            <div className="flex flex-col gap-2 text-center items-center">
                                <span className="text-[#1db954] font-black uppercase tracking-[0.4em] text-xs">Hall of Fame</span>
                                <h2 className="text-5xl md:text-7xl font-black tracking-tighter italic">Weekly <span className="text-[#1db954]">Champions</span></h2>
                                <p className="text-[#a1a1aa] font-bold italic max-w-lg">Songs that dominated your weekly listening the most times</p>
                            </div>

                            {podiumLoading ? (
                                <div className="h-[400px] flex items-center justify-center opacity-20">
                                    <Trophy size={64} className="animate-pulse" />
                                </div>
                            ) : (
                                <WeeklyPodium entries={podiumData || []} />
                            )}
                        </div>

                        
                                {/* Top Performers Row */}
                        <div className="flex flex-col gap-12">
                            {/* Top Artists Gallery */}
                            <div className="flex flex-col gap-8">
                                <div className="flex flex-col gap-2">
                                    <h2 className="text-4xl font-black uppercase tracking-tighter">Hall of Fame</h2>
                                    <p className="text-[#a1a1aa] font-bold italic text-lg opacity-80">Your most played artists</p>
                                </div>
                                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6">
                                    {topArtists.slice(0, 24).map((artist, i) => (
                                        <motion.div
                                            key={artist.id || artist.name}
                                            initial={{ opacity: 0, scale: 0.9 }}
                                            animate={{ opacity: 1, scale: 1 }}
                                            transition={{ delay: i * 0.05 }}
                                            className="group flex flex-col gap-5 cursor-pointer"
                                            onClick={() => navigate(`/artist/${artist.id || artist.name}`)}
                                        >
                                            <div className="relative aspect-square overflow-hidden rounded-3xl shadow-xl transition-transform duration-500 group-hover:scale-105 group-hover:shadow-[0_20px_40px_rgba(29,185,84,0.3)]">
                                                {artist.album_image ? (
                                                    <img
                                                        src={artist.album_image}
                                                        className="w-full h-full object-cover transition-all duration-700"
                                                        alt={artist.name}
                                                    />
                                                ) : (
                                                    <div className="w-full h-full bg-white/5 flex items-center justify-center">
                                                        <User size={48} className="text-white/20" />
                                                    </div>
                                                )}
                                                <div className="absolute top-3 left-3 bg-black/80 backdrop-blur-md px-3 py-1 rounded-full text-xs font-black italic">
                                                    #{i + 1}
                                                </div>
                                            </div>
                                            <div className="flex flex-col gap-1 px-1">
                                                <span className="font-black text-lg truncate group-hover:text-[#1db954] transition-colors">{artist.name}</span>
                                                <div className="flex items-center gap-2">
                                                    <div className="h-1 flex-1 bg-white/5 rounded-full overflow-hidden">
                                                        <motion.div
                                                            initial={{ width: 0 }}
                                                            animate={{ width: `${(artist.play_count / (topArtists[0]?.play_count || 1)) * 100}%` }}
                                                            className="h-full bg-[#1db954]"
                                                        />
                                                    </div>
                                                    <span className="text-[#a1a1aa] text-xs font-black">{artist.play_count}</span>
                                                </div>
                                            </div>
                                        </motion.div>
                                    ))}
                                </div>
                            </div>

                            {/* Top Albums Gallery */}
                            <div className="flex flex-col gap-8">
                                <div className="flex flex-col gap-2">
                                    <h2 className="text-4xl font-black uppercase tracking-tighter">Collections</h2>
                                    <p className="text-[#a1a1aa] font-bold italic text-lg opacity-80 text-left">Your most played albums</p>
                                </div>
                                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6">
                                    {topAlbums.slice(0, 24).map((album, i) => (
                                        <motion.div
                                            key={album.name + i}
                                            initial={{ opacity: 0, scale: 0.9 }}
                                            animate={{ opacity: 1, scale: 1 }}
                                            transition={{ delay: i * 0.05 }}
                                            className="group flex flex-col gap-5"
                                        >
                                            <div className="relative aspect-square overflow-hidden rounded-3xl shadow-xl transition-transform duration-500 group-hover:scale-105 group-hover:shadow-[0_20px_40px_rgba(29,185,84,0.3)]">
                                                {album.album_image ? (
                                                    <img
                                                        src={album.album_image}
                                                        className="w-full h-full object-cover transition-all duration-700"
                                                        alt={album.name}
                                                    />
                                                ) : (
                                                    <div className="w-full h-full bg-white/5 flex items-center justify-center">
                                                        <Sparkles size={48} className="text-white/20" />
                                                    </div>
                                                )}
                                                <div className="absolute top-3 left-3 bg-black/80 backdrop-blur-md px-3 py-1 rounded-full text-xs font-black italic">
                                                    #{i + 1}
                                                </div>
                                            </div>
                                            <div className="flex flex-col gap-1 px-1">
                                                <span className="font-black text-lg truncate group-hover:text-[#1db954] transition-colors">{album.name.split(' - ')[0]}</span>
                                                <div className="flex items-center gap-2">
                                                    <div className="h-1 flex-1 bg-white/5 rounded-full overflow-hidden">
                                                        <motion.div
                                                            initial={{ width: 0 }}
                                                            animate={{ width: `${(album.play_count / (topAlbums[0]?.play_count || 1)) * 100}%` }}
                                                            className="h-full bg-[#1db954]"
                                                        />
                                                    </div>
                                                    <span className="text-[#a1a1aa] text-xs font-black">{album.play_count}</span>
                                                </div>
                                            </div>
                                        </motion.div>
                                    ))}
                                </div>
                            </div>

                            {/* Top Tracks List */}
                            <div className="flex flex-col gap-8">
                                <div className="flex flex-col gap-2">
                                    <h2 className="text-4xl font-black uppercase tracking-tighter text-right italic">Eternal Tracks</h2>
                                    <p className="text-[#a1a1aa] font-bold text-lg opacity-80 text-right">Songs on repeat since the beginning</p>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    {topTracks.slice(0, 10).map((track, i) => (
                                        <motion.div
                                            key={(track.id || track.name) + i}
                                            initial={{ opacity: 0, x: i % 2 === 0 ? -20 : 20 }}
                                            animate={{ opacity: 1, x: 0 }}
                                            transition={{ delay: i * 0.05 }}
                                            className="glass-card flex items-center gap-6 p-4 rounded-3xl hover:bg-white/10 transition-all group cursor-default"
                                        >
                                            <span className="w-8 text-right text-sm font-black italic opacity-30 group-hover:opacity-100 transition-opacity">#{i + 1}</span>
                                            {track.album_image && (
                                                <div className="relative flex-shrink-0">
                                                    <img src={track.album_image} className="w-16 h-16 rounded-2xl object-cover shadow-lg" alt={track.name} />
                                                    <div className="absolute inset-0 bg-[#1db954]/0 group-hover:bg-[#1db954]/20 rounded-2xl transition-colors" />
                                                </div>
                                            )}
                                            <div className="flex flex-col gap-1 flex-1 overflow-hidden">
                                                <span className="font-black text-xl truncate group-hover:translate-x-1 transition-transform">{track.name}</span>
                                                <span className="text-[#a1a1aa] font-bold text-sm truncate uppercase tracking-widest">{track.artist_names}</span>
                                            </div>
                                            <div className="flex flex-col items-center justify-center px-4 py-2 rounded-2xl bg-white/5 border border-white/5">
                                                <span className="text-[#1db954] text-xl font-black leading-none">{track.play_count}</span>
                                                <span className="text-[10px] font-black uppercase tracking-widest opacity-40">PLAYS</span>
                                            </div>
                                        </motion.div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    
                            </div>
                        )}

                        {activeTab === 'trends' && (
                            <div className="flex flex-col animate-in fade-in duration-500">
                                {/* Analytics Section */}
                        <div className="flex flex-col gap-8 mb-16">
                            {/* Listening Trends Chart - Full Width */}
                            <div className="glass-card p-10 flex flex-col gap-8">
                                <div className="flex flex-col gap-1">
                                    <h3 className="text-xl font-black uppercase tracking-widest">Listening Trends</h3>
                                    <p className="text-[#a1a1aa] font-bold italic">Monthly stream counts over history</p>
                                </div>
                                <div className="h-[350px] min-h-[350px] min-w-0">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <AreaChart data={timeData?.monthly ?? []}>
                                            <defs>
                                                <linearGradient id="colorGreen" x1="0" y1="0" x2="0" y2="1">
                                                    <stop offset="5%" stopColor="#1db954" stopOpacity={0.3} />
                                                    <stop offset="95%" stopColor="#1db954" stopOpacity={0} />
                                                </linearGradient>
                                            </defs>
                                            <XAxis dataKey="month" hide />
                                            <YAxis hide />
                                            <Tooltip
                                                contentStyle={{ background: '#121214', border: 'none', borderRadius: '16px', boxShadow: '0 20px 50px rgba(0,0,0,0.5)', fontWeight: 900 }}
                                            />
                                            <Area type="monotone" dataKey="count" stroke="#1db954" strokeWidth={4} fillOpacity={1} fill="url(#colorGreen)" />
                                        </AreaChart>
                                    </ResponsiveContainer>
                                </div>
                            </div>

                            {/* Side-by-Side: Weekday Pulse & Listening Rhythm */}
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                                {/* Weekday Pulse */}
                                <div className="glass-card p-10 flex flex-col gap-8">
                                    <div className="flex flex-col gap-1">
                                        <h3 className="text-xl font-black uppercase tracking-widest">Weekly Pulse</h3>
                                        <p className="text-[#a1a1aa] font-bold italic">Busiest days of the week</p>
                                    </div>
                                    <div className="h-[350px] min-h-[350px] min-w-0">
                                        <ResponsiveContainer width="100%" height="100%">
                                            <BarChart data={timeData?.weekday ?? []}>
                                                <XAxis
                                                    dataKey="day"
                                                    tickFormatter={(day) => ['S', 'M', 'T', 'W', 'T', 'F', 'S'][day] || day}
                                                    tick={{ fill: 'rgba(255,255,255,0.4)', fontSize: 12, fontWeight: 900 }}
                                                    axisLine={false}
                                                    tickLine={false}
                                                />
                                                <YAxis hide />
                                                <Tooltip
                                                    labelFormatter={(day) => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][day]}
                                                    formatter={(value: any) => [value, 'Avg. Streams']}
                                                    contentStyle={{ background: '#121214', border: 'none', borderRadius: '16px', fontWeight: 900 }}
                                                    cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                                                />
                                                <Bar dataKey="count" fill="#1db954" radius={[6, 6, 6, 6]} />
                                            </BarChart>
                                        </ResponsiveContainer>
                                    </div>
                                </div>

                                {/* Listening Rhythm (Activity Rhythm Graph) */}
                                <div className="glass-card p-10 flex flex-col gap-8">
                                    <div className="flex flex-col gap-1">
                                        <h3 className="text-xl font-black uppercase tracking-widest">Listening Rhythm</h3>
                                        <p className="text-[#a1a1aa] font-bold italic">Average activity by hour of the day</p>
                                    </div>
                                    <div className="min-w-0">
                                        {activityData && <ActivityRhythmGraph data={activityData} />}
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Race to the Top Section */}
                        <div className="glass-card p-10 flex flex-col gap-8 mb-16">
                            <div className="flex flex-col gap-1">
                                <h3 className="text-xl font-black uppercase tracking-widest flex items-center gap-3">
                                    <TrendingUp className="text-[#1db954]" size={24} /> Race to the Top
                                </h3>
                                <p className="text-[#a1a1aa] font-bold italic text-sm">Follow the most played tracks day by day</p>
                            </div>
                            <div className="h-[450px] w-full">
                                {raceLoading ? (
                                    <div className="w-full h-full flex items-center justify-center opacity-30">
                                        <Sparkles className="animate-pulse" size={32} />
                                    </div>
                                ) : (
                                    <TopTrackRaceChart data={raceData?.data || []} tracks={raceData?.tracks || []} />
                                )}
                            </div>
                        </div>

                        {/* Weekly Champions Section */}
                        <div className="glass-card p-10 flex flex-col gap-8 mb-16">
                            <div className="flex flex-col gap-1 text-right items-end">
                                <h3 className="text-xl font-black uppercase tracking-widest flex items-center gap-3">
                                    Weekly Champions <Award className="text-[#1db954]" size={24} />
                                </h3>
                                <p className="text-[#a1a1aa] font-bold italic text-sm">Your most played song for each week</p>
                            </div>
                            <div className="h-[350px] min-h-[350px] w-full min-w-0">
                                {weeklyLoading ? (
                                    <div className="w-full h-full flex items-center justify-center opacity-30">
                                        <Sparkles className="animate-pulse" size={32} />
                                    </div>
                                ) : (
                                    <WeeklyTopTrackChart data={weeklyData || []} />
                                )}
                            </div>
                        </div>

                        {/* Daily Activity Timeline - Full Width */}
                        <div className="glass-card p-10 flex flex-col gap-8 mb-16 min-h-[450px]">
                            <div className="flex flex-between items-center gap-8">
                                <div className="flex flex-col gap-1">
                                    <h3 className="text-xl font-black uppercase tracking-widest flex items-center gap-3">
                                        <Calendar className="text-[#1db954]" size={24} /> Daily Activity
                                    </h3>
                                    <p className="text-[#a1a1aa] font-bold italic text-sm">Listening vs Stopped</p>
                                </div>
                                <div className="flex items-center gap-4">
                                    <div className="relative group">
                                        <input
                                            type="date"
                                            value={timelineDate}
                                            onChange={(e) => setTimelineDate(e.target.value)}
                                            style={{ colorScheme: 'dark' }}
                                            className="premium-date-input bg-white/5 border border-white/10 rounded-full py-2 text-xs font-black text-white focus:outline-none focus:border-[#1db954]/50 hover:bg-white/10 transition-all"
                                        />
                                        <Calendar size={14} className="absolute right-4 top-1/2 -translate-y-1/2 text-[#1db954] pointer-events-none" />
                                    </div>
                                </div>
                            </div>
                            {timelineData && (
                                <DailyTimelineGraph
                                    data={timelineData}
                                />
                            )}
                        </div>

                        
                                {/* ADVANCED ANALYTICS: Genres and Diversity */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-16">
                            {/* Genre Distribution */}
                            <div className="glass-card p-10 flex flex-col gap-8">
                                <div className="flex flex-col gap-1">
                                    <h3 className="text-xl font-black uppercase tracking-widest flex items-center gap-3">
                                        <Music className="text-[#1db954]" size={24} /> Genre Flavor
                                    </h3>
                                    <p className="text-[#a1a1aa] font-bold italic">Top genres in your collection</p>
                                </div>
                                <div className="min-h-[400px] flex items-center justify-between">
                                    <div className="flex-1 h-[400px] min-w-0">
                                        <ResponsiveContainer width="100%" height="100%">
                                            <PieChart>
                                                <Pie
                                                    data={processedGenres}
                                                    dataKey="count"
                                                    nameKey="name"
                                                    cx="50%"
                                                    cy="50%"
                                                    innerRadius={90}
                                                    outerRadius={130}
                                                    paddingAngle={2}
                                                    stroke="none"
                                                >
                                                    {processedGenres.map((_, index) => (
                                                        <Cell
                                                            key={`cell-${index}`}
                                                            fill={GENRE_COLORS[index % GENRE_COLORS.length]}
                                                        />
                                                    ))}
                                                </Pie>
                                                <Tooltip
                                                    contentStyle={{
                                                        background: '#121214',
                                                        border: 'none',
                                                        borderRadius: '16px',
                                                        fontWeight: 900,
                                                        boxShadow: '0 10px 30px rgba(0,0,0,0.5)',
                                                        padding: '12px'
                                                    }}
                                                />
                                            </PieChart>
                                        </ResponsiveContainer>
                                    </div>
                                    <div className="flex flex-col gap-4 min-w-[180px] ml-6">
                                        {processedGenres.slice(0, 8).map((g, i) => (
                                            <div key={g.name} className="flex flex-col gap-1.5 group">
                                                <div className="flex items-center gap-3">
                                                    <div
                                                        className="w-3.5 h-3.5 rounded-full shadow-[0_0_10px_rgba(0,0,0,0.2)]"
                                                        style={{ backgroundColor: GENRE_COLORS[i % GENRE_COLORS.length] }}
                                                    />
                                                    <span className="text-xs font-black uppercase tracking-wider text-white/90 truncate max-w-[130px]">
                                                        {g.name}
                                                    </span>
                                                </div>
                                                <div className="flex items-center gap-2.5 ml-6">
                                                    <div className="h-1.5 bg-white/5 rounded-full flex-1 overflow-hidden">
                                                        <motion.div
                                                            initial={{ width: 0 }}
                                                            animate={{ width: `${(g.count / processedGenres.reduce((acc, c) => acc + c.count, 0) * 100)}%` }}
                                                            className="h-full rounded-full"
                                                            style={{ backgroundColor: GENRE_COLORS[i % GENRE_COLORS.length] }}
                                                        />
                                                    </div>
                                                    <span className="text-[11px] font-bold text-[#1db954]">{g.count}</span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>

                            {/* Explorer Diversity Index */}
                            <div className="glass-card p-10 flex flex-col justify-between gap-8 bg-linear-to-br from-[#121214] to-[#f59e0b]/5 border-[#f59e0b]/10">
                                <div className="flex flex-col gap-1">
                                    <h3 className="text-xl font-black uppercase tracking-widest flex items-center gap-3">
                                        <Globe className="text-[#f59e0b]" size={24} /> Discovery Level
                                    </h3>
                                    <p className="text-[#a1a1aa] font-bold italic">Musical exploration depth</p>
                                </div>

                                <div className="flex flex-col items-center gap-6 py-4">
                                    <div className="relative">
                                        <svg className="w-48 h-48 transform -rotate-90">
                                            <circle cx="96" cy="96" r="88" stroke="currentColor" strokeWidth="12" fill="transparent" className="text-white/5" />
                                            <motion.circle
                                                cx="96" cy="96" r="88" stroke="currentColor" strokeWidth="12" fill="transparent"
                                                strokeDasharray={552.92}
                                                initial={{ strokeDashoffset: 552.92 }}
                                                animate={{ strokeDashoffset: 552.92 - (552.92 * (diversity?.diversity_score ?? 0)) / 100 }}
                                                transition={{ duration: 2, ease: "easeOut" }}
                                                className="text-[#f59e0b]"
                                            />
                                        </svg>
                                        <div className="absolute inset-0 flex flex-col items-center justify-center">
                                            <span className="text-5xl font-black text-[#f59e0b]">{diversity?.diversity_score ?? 0}%</span>
                                            <span className="text-[10px] font-black uppercase tracking-widest opacity-40">Diversity</span>
                                        </div>
                                    </div>
                                    <div className="flex flex-col items-center gap-1">
                                        <span className="text-4xl font-black tracking-tighter uppercase italic text-white">{diversity?.level ?? 'Explorer'}</span>
                                        <div className="flex items-center gap-2 text-[#f59e0b] font-black uppercase tracking-widest text-xs">
                                            <Award size={14} /> Higher is more diverse
                                        </div>
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-4 mt-4">
                                    <div className="p-4 rounded-2xl bg-white/5 flex flex-col">
                                        <span className="text-[10px] font-black uppercase tracking-widest opacity-40">Unique/Plays</span>
                                        <span className="text-lg font-black">{((diversity?.unique_artists ?? 0) / (diversity?.total_plays ?? 1) * 100).toFixed(1)}%</span>
                                    </div>
                                    <div className="p-4 rounded-2xl bg-white/5 flex flex-col">
                                        <span className="text-[10px] font-black uppercase tracking-widest opacity-40">Coverage</span>
                                        <span className="text-lg font-black">{diversity?.unique_tracks} tracks</span>
                                    </div>
                                </div>
                            </div>
                        </div>

                        
                            </div>
                        )}

                        {activeTab === 'habits' && (
                            <div className="flex flex-col animate-in fade-in duration-500">
                                <DashboardHabitsTab 
                                    stats={dashboardData?.data} 
                                    lastCalculated={dashboardData?.last_calculated_at || ''} 
                                />
                            </div>
                        )}

                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
};

/* ── Helper Components ──────────────────────────────────────────────────── */

const CountUp: React.FC<{ value: number; suffix?: string }> = ({ value, suffix = '' }) => {
    const [display, setDisplay] = useState(0);

    useEffect(() => {
        if (!value) return;
        let start = 0;
        const end = value;
        const duration = 2500;
        const frameRate = 1000 / 60;
        const increment = end / (duration / frameRate);
        const timer = setInterval(() => {
            start += increment;
            if (start >= end) {
                setDisplay(end);
                clearInterval(timer);
            } else {
                setDisplay(Math.floor(start));
            }
        }, frameRate);
        return () => clearInterval(timer);
    }, [value]);

    return (
        <span className="text-4xl md:text-5xl font-black tracking-tight leading-none text-white drop-shadow-xl">
            {display.toLocaleString()}{suffix}
        </span>
    );
};

const StatCard: React.FC<{ label: string; value: number | string | undefined; icon: React.ReactNode; description: string; suffix?: string }> = ({ label, value, icon, description, suffix = '' }) => (
    <div className="glass-card flex flex-col justify-between p-8 group transition-all duration-500 hover:ring-2 hover:ring-[#1db954]/50 hover:-translate-y-2">
        <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between mb-4">
                <div className="p-4 rounded-2xl bg-[#1db954]/10 text-[#1db954] group-hover:scale-110 group-hover:bg-[#1db954] group-hover:text-black transition-all duration-500">
                    {icon}
                </div>
            </div>
            <span className="text-[#a1a1aa] text-xs font-black uppercase tracking-[0.2em] mb-1">{label}</span>
            <span className="text-3xl font-black tracking-tighter">
                {typeof value === 'number' ? value.toLocaleString() : (value ?? '—')}{suffix}
            </span>
        </div>
        <p className="text-[#a1a1aa] text-xs font-bold mt-6 italic opacity-60 group-hover:opacity-100 transition-opacity">
            {description}
        </p>
    </div>
);
