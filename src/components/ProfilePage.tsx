import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useProfile } from '../hooks/useSpotifyData';
import { useSettings, useResetDatabase, useEnrichMetadata, useSystemStatus } from '../hooks/useHistoricalStats';
import { EnrichmentLab } from './EnrichmentLab';
import { 
    Shield, Award, Mail, User, ExternalLink, ArrowLeft, Globe, Clock, CheckCircle2, Sparkles, RefreshCw, Database, Activity, Server, Zap 
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';

interface SpotifyProfile {
    display_name: string;
    product: string;
    images?: { url: string }[];
    email?: string;
    followers?: { total: number };
    country?: string;
    external_urls?: { spotify: string };
}

interface ProfilePageProps {
    token: string;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({ token }) => {
    const { data: profile, isLoading: loadingProfile } = useProfile(token) as { data: SpotifyProfile | undefined, isLoading: boolean };
    const { settings, updateSetting, isUpdating } = useSettings(token);
    const { mutate: resetDatabase, isPending: isResetting } = useResetDatabase(token);
    const { mutate: enrichMetadata, isPending: isEnriching } = useEnrichMetadata(token);
    const { data: status } = useSystemStatus(token);
    const navigate = useNavigate();

    const [saveFeedback, setSaveFeedback] = React.useState(false);
    const [showResetConfirm, setShowResetConfirm] = React.useState(false);

    const timezones = React.useMemo(() => {
        try {
            return (Intl as any).supportedValuesOf('timeZone') as string[];
        } catch {
            return ['UTC'];
        }
    }, []);

    const handleTimezoneChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
        const newValue = event.target.value;
        updateSetting({ key: 'timezone', value: newValue });
        setSaveFeedback(true);
        setTimeout(() => setSaveFeedback(false), 2000);
    };

    const handleReset = () => {
        resetDatabase(undefined, {
            onSuccess: () => {
                setShowResetConfirm(false);
                // Optionally redirect to home or show a snackbar
                navigate('/');
            }
        });
    };

    if (loadingProfile) {
        return (
            <div className="flex items-center justify-center min-h-[calc(100vh-var(--header-height))]">
                <div className="text-2xl font-black animate-pulse uppercase tracking-widest italic text-[#1db954]">Loading Profile...</div>
            </div>
        );
    }

    if (!profile) return null;

    return (
        <div className="min-h-[calc(100vh-var(--header-height))] w-full flex flex-col pt-8 pb-20 relative px-4 md:px-12">
            <button
                onClick={() => navigate('/')}
                className="fixed top-8 left-8 md:left-12 w-12 h-12 rounded-full bg-white/5 flex items-center justify-center hover:bg-white/10 transition-all z-50 text-[#a1a1aa]"
                title="Back to Dashboard"
            >
                <ArrowLeft size={24} />
            </button>

            <div className="app-container max-w-[1200px] mx-auto w-full pt-12">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
                    {/* Left Column - User Info */}
                    <div className="lg:col-span-4 flex flex-col gap-8">
                        <motion.div
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.1 }}
                            className="glass-card p-10 flex flex-col items-center text-center gap-8 relative overflow-hidden"
                        >
                            <div className="absolute top-0 left-0 w-full h-2 bg-[#1db954]" />
                            
                            <div className="relative w-48 h-48 md:w-56 md:h-56">
                                {profile.images?.[0]?.url ? (
                                    <img
                                        src={profile.images[0].url}
                                        alt={profile.display_name}
                                        className="w-full h-full rounded-full object-cover border-4 border-[#1db954] shadow-[0_20px_50px_rgba(29,185,84,0.3)]"
                                    />
                                ) : (
                                    <div className="w-full h-full rounded-full bg-linear-to-br from-[#1db954] to-[#179443] flex items-center justify-center text-8xl font-black text-black shadow-[0_20px_50px_rgba(29,185,84,0.3)]">
                                        {profile.display_name?.charAt(0)?.toUpperCase()}
                                    </div>
                                )}
                                <div className="absolute bottom-2 right-2 p-3 rounded-full bg-[#1db954] text-black shadow-xl ring-4 ring-[#1a1a1e]">
                                    <Shield size={24} strokeWidth={3} />
                                </div>
                            </div>

                            <div className="flex flex-col gap-2">
                                <h1 className="text-4xl font-black tracking-tighter uppercase italic bg-linear-to-r from-white to-white/60 bg-clip-text text-transparent leading-none">
                                    {profile.display_name}
                                </h1>
                                <p className="text-[#a1a1aa] font-bold uppercase tracking-widest text-xs italic">
                                    Spotify {profile.product} User
                                </p>
                            </div>

                            <a
                                href={profile.external_urls?.spotify}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn-primary w-full flex items-center justify-center gap-2"
                            >
                                <span>Open on Spotify</span>
                                <ExternalLink size={18} />
                            </a>
                        </motion.div>

                        <div className="p-6 rounded-3xl bg-[#1db954]/5 border border-[#1db954]/20">
                            <p className="text-xs md:text-sm text-[#a1a1aa] font-bold leading-relaxed italic">
                                "Your historical stats and recent activity are being synced to provide you with personalized insights. Keep listening!"
                            </p>
                        </div>
                    </div>

                    {/* Right Column - Account Details & Settings */}
                    <div className="lg:col-span-8 flex flex-col gap-8">
                        <motion.div
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.2 }}
                            className="flex flex-col gap-8"
                        >
                            {/* Account Details */}
                            <div className="glass-card p-8 flex flex-col gap-8">
                                <h3 className="text-2xl font-black tracking-tighter uppercase italic flex items-center gap-3">
                                    <Award className="text-[#1db954]" />
                                    <span>Account Details</span>
                                </h3>

                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                    <div className="p-6 rounded-2xl bg-white/5 border border-white/5 flex flex-col gap-1">
                                        <div className="flex items-center gap-2 text-[#a1a1aa] mb-2">
                                            <Mail size={16} />
                                            <span className="text-[10px] font-black uppercase tracking-widest italic">Email</span>
                                        </div>
                                        <span className="font-bold text-sm truncate">{profile.email}</span>
                                    </div>

                                    <div className="p-6 rounded-2xl bg-white/5 border border-white/5 flex flex-col gap-1">
                                        <div className="flex items-center gap-2 text-[#a1a1aa] mb-2">
                                            <User size={16} />
                                            <span className="text-[10px] font-black uppercase tracking-widest italic">Followers</span>
                                        </div>
                                        <span className="font-black text-xl">{profile.followers?.total?.toLocaleString() || 0}</span>
                                    </div>

                                    <div className="p-6 rounded-2xl bg-white/5 border border-white/5 flex flex-col gap-1">
                                        <div className="flex items-center gap-2 text-[#a1a1aa] mb-2">
                                            <Shield size={16} />
                                            <span className="text-[10px] font-black uppercase tracking-widest italic">Country</span>
                                        </div>
                                        <span className="font-black text-xl uppercase italic tracking-widest">{profile.country}</span>
                                    </div>
                                </div>
                            </div>

                            {/* App Preferences */}
                            <div className="glass-card p-8 flex flex-col gap-8">
                                <h3 className="text-2xl font-black tracking-tighter uppercase italic flex items-center gap-3">
                                    <Globe className="text-[#1db954]" />
                                    <span>App Preferences</span>
                                </h3>

                                <div className="p-8 rounded-2xl bg-white/5 border border-white/5">
                                    <div className="flex items-center justify-between mb-4">
                                        <div className="flex items-center gap-3 text-[#a1a1aa]">
                                            <Clock size={20} />
                                            <span className="text-xs font-black uppercase tracking-widest italic">Time Zone Selection</span>
                                        </div>
                                        <AnimatePresence>
                                            {saveFeedback && (
                                                <motion.div 
                                                    initial={{ opacity: 0, scale: 0.9 }}
                                                    animate={{ opacity: 1, scale: 1 }}
                                                    exit={{ opacity: 0, scale: 0.9 }}
                                                    className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#1db954] text-black text-[10px] font-black uppercase tracking-widest italic"
                                                >
                                                    <CheckCircle2 size={12} strokeWidth={3} />
                                                    <span>Settings Saved</span>
                                                </motion.div>
                                            )}
                                        </AnimatePresence>
                                    </div>
                                    
                                    <div className="relative group">
                                        <select 
                                            value={settings.timezone || 'UTC'} 
                                            onChange={handleTimezoneChange}
                                            disabled={isUpdating}
                                            className="w-full h-14 pl-5 pr-12 bg-black/40 border-2 border-white/5 rounded-xl text-white font-bold text-sm appearance-none cursor-pointer focus:border-[#1db954] transition-all outline-hidden"
                                        >
                                            <option value="UTC">UTC (Universal Coordinated Time)</option>
                                            {timezones.map(tz => (
                                                <option key={tz} value={tz}>{tz}</option>
                                            ))}
                                        </select>
                                        <div className="absolute right-5 top-1/2 -translate-y-1/2 pointer-events-none text-[#a1a1aa] group-hover:text-white transition-colors">
                                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="m6 9 6 6 6-6"/>
                                            </svg>
                                        </div>
                                    </div>
                                    <p className="text-[10px] font-bold text-[#a1a1aa] uppercase italic mt-4 opacity-50 tracking-wider">
                                        Used to synchronize your activity graphs and historical logs with your local perspective.
                                    </p>
                                </div>
                            </div>

                            {/* System Status Dashboard */}
                            <div className="glass-card p-8 flex flex-col gap-8">
                                <div className="flex items-center justify-between">
                                    <h3 className="text-2xl font-black tracking-tighter uppercase italic flex items-center gap-3">
                                        <Activity className="text-[#1db954]" />
                                        <span>System Status</span>
                                    </h3>
                                    {status && (
                                        <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-white/5 border border-white/10">
                                            <div className={`w-2 h-2 rounded-full ${status.workers.syncing || status.workers.enriching ? 'bg-yellow-500 animate-pulse' : 'bg-[#1db954]'}`} />
                                            <span className="text-[10px] font-black uppercase tracking-widest opacity-70">
                                                {status.workers.syncing ? 'Syncing Activity' : status.workers.enriching ? 'Enriching Data' : 'Live & Healthy'}
                                            </span>
                                        </div>
                                    )}
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    {/* Background Workers */}
                                    <div className="p-6 rounded-2xl bg-white/5 border border-white/5 flex flex-col gap-4">
                                        <div className="flex items-center gap-2 text-[#a1a1aa]">
                                            <Server size={18} />
                                            <span className="text-xs font-black uppercase tracking-widest italic">Background Pipeline</span>
                                        </div>
                                        <div className="flex flex-col gap-3">
                                            <div className="flex items-center justify-between">
                                                <span className="text-sm font-bold opacity-70">Recent Activity Sync</span>
                                                <span className={`text-[10px] font-black px-2 py-0.5 rounded-sm ${status?.workers.syncing ? 'bg-yellow-500/20 text-yellow-500' : 'bg-[#1db954]/20 text-[#1db954]'}`}>
                                                    {status?.workers.syncing ? 'RUNNING' : 'IDLE'}
                                                </span>
                                            </div>
                                            <div className="flex items-center justify-between">
                                                <span className="text-sm font-bold opacity-70">Metadata Enrichment</span>
                                                <span className={`text-[10px] font-black px-2 py-0.5 rounded-sm ${status?.workers.enriching ? 'bg-yellow-500/20 text-yellow-500' : 'bg-[#1db954]/20 text-[#1db954]'}`}>
                                                    {status?.workers.enriching ? 'RUNNING' : 'IDLE'}
                                                </span>
                                            </div>
                                            <div className="h-px bg-white/5 my-1" />
                                            <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest opacity-40 italic">
                                                <span>Last Activity Sync</span>
                                                <span>{status?.timestamps.last_sync ? new Date(status.timestamps.last_sync).toLocaleString([], { hour: '2-digit', minute: '2-digit' }) : 'Never'}</span>
                                            </div>
                                            {status?.last_error && (
                                                <div className="mt-4 p-3 rounded-lg bg-red-500/10 border border-red-500/20 flex flex-col gap-1.5">
                                                    <div className="flex items-center gap-2 text-red-500">
                                                        <Shield size={12} strokeWidth={3} />
                                                        <span className="text-[10px] font-black uppercase tracking-widest italic">Pipeline Warning</span>
                                                    </div>
                                                    <p className="text-[10px] font-bold text-red-500/80 leading-relaxed italic break-words">
                                                        {status.last_error}
                                                    </p>
                                                    <p className="text-[8px] font-bold text-red-500/40 uppercase tracking-tighter">
                                                        The pipeline will auto-retry the next batch.
                                                    </p>
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    {/* Enrichment Queue */}
                                    <div className="p-6 rounded-2xl bg-white/5 border border-white/5 flex flex-col gap-4">
                                        <div className="flex items-center gap-2 text-[#a1a1aa]">
                                            <Zap size={18} />
                                            <span className="text-xs font-black uppercase tracking-widest italic">Enrichment Queue</span>
                                        </div>
                                        <div className="grid grid-cols-3 gap-2">
                                            <div className="flex flex-col">
                                                <span className="text-xl font-black text-[#1db954]">
                                                    {(status?.queue.track.pending || 0) + (status?.queue.artist.pending || 0) + (status?.queue.album.pending || 0)}
                                                </span>
                                                <span className="text-[8px] font-black uppercase tracking-tighter opacity-40">Pending</span>
                                            </div>
                                            <div className="flex flex-col">
                                                <span className="text-xl font-black text-yellow-500">
                                                    {(status?.queue.track.processing || 0) + (status?.queue.artist.processing || 0) + (status?.queue.album.processing || 0)}
                                                </span>
                                                <span className="text-[8px] font-black uppercase tracking-tighter opacity-40">Processing</span>
                                            </div>
                                            <div className="flex flex-col">
                                                <span className="text-xl font-black text-red-500">
                                                    {(status?.queue.track.failed || 0) + (status?.queue.artist.failed || 0) + (status?.queue.album.failed || 0)}
                                                </span>
                                                <span className="text-[8px] font-black uppercase tracking-tighter opacity-40 text-red-500/60">Failed</span>
                                            </div>
                                        </div>

                                        {status?.queue.latest_failures && status.queue.latest_failures.length > 0 && (
                                            <div className="flex flex-col gap-2 mt-2">
                                                <span className="text-[9px] font-black uppercase tracking-widest opacity-40 italic">Recent Failures</span>
                                                <div className="flex flex-col gap-1.5 max-h-[120px] overflow-y-auto pr-1 no-scrollbar">
                                                    {status.queue.latest_failures.slice(0, 5).map((f: any, i: number) => (
                                                        <div key={i} className="p-2 rounded-lg bg-red-500/5 border border-red-500/10 flex flex-col gap-1">
                                                            <div className="flex items-center justify-between gap-2">
                                                                <span className="text-[9px] font-black text-red-500 uppercase tracking-tighter">{f.entity_type}: {f.entity_id}</span>
                                                                <span className="text-[8px] font-medium opacity-30">{new Date(f.updated_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                                            </div>
                                                            <p className="text-[9px] font-bold text-red-500/70 italic leading-tight truncate">
                                                                {f.error_message || 'Unknown error'}
                                                            </p>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    {/* Database Performance */}
                                    <div className="p-6 rounded-2xl bg-white/10 border border-[#1db954]/20 md:col-span-2 flex flex-col gap-6">
                                        <div className="flex items-center justify-between">
                                            <div className="flex items-center gap-2 text-[#1db954]">
                                                <Database size={18} />
                                                <span className="text-xs font-black uppercase tracking-widest italic text-white">Database Performance</span>
                                            </div>
                                            <div className="flex items-center gap-4">
                                                <div className="flex flex-col items-end">
                                                    <span className="text-xs font-black text-[#1db954]">{status?.database.avgDuration.toFixed(2)}ms</span>
                                                    <span className="text-[8px] font-black opacity-40 uppercase">AVG LATENCY</span>
                                                </div>
                                                <div className="flex flex-col items-end">
                                                    <span className="text-xs font-black text-white">{status?.database.totalQueries}</span>
                                                    <span className="text-[8px] font-black opacity-40 uppercase">TOTAL QUERIES</span>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Activity Spark (Simplified Last Queries) */}
                                        <div className="flex flex-wrap gap-1 items-end h-8">
                                            {status?.database.lastQueries.slice().reverse().map((q: any, i: number) => (
                                                <div 
                                                    key={i} 
                                                    className="w-1 bg-[#1db954]/40 hover:bg-[#1db954] transition-all rounded-full"
                                                    style={{ height: `${Math.min(100, (q.duration / 50) * 100)}%` }}
                                                    title={`${q.duration.toFixed(1)}ms: ${q.sql}`}
                                                />
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Data Management */}
                            <div className="glass-card p-8 flex flex-col gap-8">
                                <h3 className="text-2xl font-black tracking-tighter uppercase italic flex items-center gap-3">
                                    <Sparkles className="text-[#1db954]" />
                                    <span>Data Management</span>
                                </h3>

                                <div className="p-8 rounded-2xl bg-white/5 border border-white/5 flex flex-col md:flex-row items-center justify-between gap-6 hover:bg-white/10 transition-all">
                                    <div className="flex flex-col gap-2">
                                        <div className="flex items-center gap-3 text-[#a1a1aa]">
                                            <RefreshCw size={20} className={isEnriching ? 'animate-spin' : ''} />
                                            <span className="text-xs font-black uppercase tracking-widest italic">Repair Metadata</span>
                                        </div>
                                        <p className="text-xs text-[#a1a1aa] font-bold italic max-w-sm">
                                            If you see missing album covers or generic names, this will fetch the latest metadata from Spotify for your history.
                                        </p>
                                    </div>
                                    
                                    <button
                                        onClick={() => enrichMetadata()}
                                        disabled={isEnriching}
                                        className="px-8 py-4 rounded-xl bg-[#1db954]/20 text-[#1db954] border-2 border-[#1db954]/30 font-black uppercase italic tracking-widest text-xs hover:bg-[#1db954] hover:text-black transition-all shadow-[0_0_30px_rgba(29,185,84,0.1)] flex items-center gap-2"
                                    >
                                        {isEnriching ? (
                                            <>
                                                <RefreshCw size={16} className="animate-spin" />
                                                <span>Repairing...</span>
                                            </>
                                        ) : (
                                            <>
                                                <RefreshCw size={16} />
                                                <span>Repair Metadata</span>
                                            </>
                                        )}
                                    </button>
                                </div>
                            </div>

                            {/* Nuclear Option */}
                            <div className="glass-card p-8 border-red-500/20 bg-red-500/5 flex flex-col gap-8">
                                <h3 className="text-2xl font-black tracking-tighter uppercase italic flex items-center gap-3 text-red-500">
                                    <Shield className="text-red-500" />
                                    <span>Nuclear Option</span>
                                </h3>

                                <div className="p-8 rounded-2xl bg-black/40 border-2 border-red-500/10 flex flex-col md:flex-row items-center justify-between gap-6">
                                    <div className="flex flex-col gap-2">
                                        <span className="text-sm font-black uppercase tracking-widest italic text-red-500/80">Reset Everything</span>
                                        <p className="text-xs text-[#a1a1aa] font-bold italic max-w-sm">
                                            This will permanently delete all your play history, settings, and cached data. 
                                            This action is irreversible.
                                        </p>
                                    </div>
                                    
                                    <div className="flex flex-col items-center gap-4">
                                        {!showResetConfirm ? (
                                            <button
                                                onClick={() => setShowResetConfirm(true)}
                                                className="px-8 py-4 rounded-xl bg-red-600/20 text-red-500 border-2 border-red-500/30 font-black uppercase italic tracking-widest text-xs hover:bg-red-600 hover:text-white transition-all shadow-[0_0_30px_rgba(220,38,38,0.1)]"
                                            >
                                                Initiate Reset
                                            </button>
                                        ) : (
                                            <div className="flex items-center gap-3">
                                                <button
                                                    onClick={() => setShowResetConfirm(false)}
                                                    className="px-6 py-3 rounded-xl bg-white/5 text-[#a1a1aa] font-black uppercase italic tracking-widest text-[10px] hover:bg-white/10 transition-all"
                                                >
                                                    Cancel
                                                </button>
                                                <button
                                                    onClick={() => handleReset()}
                                                    disabled={isResetting}
                                                    className="px-8 py-4 rounded-xl bg-red-600 text-white border-2 border-red-500 font-black uppercase italic tracking-widest text-xs hover:bg-red-500 transition-all shadow-[0_0_50px_rgba(220,38,38,0.3)] animate-pulse"
                                                >
                                                    {isResetting ? 'Wiping...' : 'Confirm Destruction'}
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </motion.div>

                        {/* Manual Enrichment Lab Section */}
                        <motion.div
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.4 }}
                            className="flex flex-col gap-8"
                        >
                            <div className="flex items-center gap-4">
                                <div className="h-px bg-white/10 flex-1" />
                                <span className="text-[10px] font-black uppercase tracking-[0.3em] text-[#a1a1aa] italic opacity-50">Manual Enrichment Lab</span>
                                <div className="h-px bg-white/10 flex-1" />
                            </div>
                            <EnrichmentLab token={token} />
                        </motion.div>
                    </div>
                </div>
            </div>
        </div>
    );
};
