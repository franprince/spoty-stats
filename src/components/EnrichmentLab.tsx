import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { usePendingEnrichment, useManualEnrichmentSteps, useSettings, useSystemStatus } from '../hooks/useHistoricalStats';
import { Zap, Play, CheckCircle2, Loader2, Trash2, Database, ArrowRight, Ban, RefreshCw, Activity, AlertTriangle, Clock } from 'lucide-react';

interface EnrichmentLabProps {
    token: string;
}

type Step = 'select' | 'create' | 'add' | 'extract' | 'delete' | 'done';

export const EnrichmentLab: React.FC<EnrichmentLabProps> = ({ token }) => {
    const [entityType, setEntityType] = useState<'track' | 'artist' | 'album'>('track');
    const [includeFailed, setIncludeFailed] = useState(true);
    const { settings, updateSetting } = useSettings(token);
    const liteMode = settings.lite_mode !== 'false'; // Default to true if not set
    
    const { data: pendingData, isLoading: loadingPending, refetch: refetchPending } = usePendingEnrichment(token, entityType, includeFailed, liteMode);
    const { createPlaylist, addTracks, extractData, deletePlaylist } = useManualEnrichmentSteps(token);
    const { data: systemStatus } = useSystemStatus(token);

    const [currentStep, setCurrentStep] = useState<Step>('select');
    const [, setPlaylistId] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [logs, setLogs] = useState<string[]>([]);

    // Determine system state
    const isRateLimited = systemStatus?.workers?.rate_limited;
    const isEnrichingWorkerBusy = systemStatus?.workers?.enriching;
    const retryAfter = systemStatus?.workers?.retry_after || 0;

    const handleResetQueue = async () => {
        if (!confirm('Are you sure you want to clear the enrichment queue? This will remove all pending/failed items. They will be repopulated during the next sync.')) return;
        try {
            const res = await fetch('/api/enrich/queue/reset', { 
                method: 'POST',
                headers: { Authorization: `Bearer ${token}` }
            });
            if (res.ok) {
                addLog('Enrichment queue has been reset.');
                refetchPending();
            }
        } catch (e) {
            console.error('Failed to reset queue:', e);
        }
    };

    const addLog = (msg: string) => setLogs((prev: string[]) => [...prev, `[${new Date().toLocaleTimeString()}] ${msg}`]);

    const handleStart = async () => {
        if (!pendingData?.ids || pendingData.ids.length === 0) return;
        
        // Playlist strategy only for tracks!
        if (entityType !== 'track') {
            setError('Manual batching is currently optimized for Tracks (Playlist strategy). Background worker handles Artists/Albums!');
            return;
        }

        if (isRateLimited) {
            setError(`System is currently Rate Limited by Spotify. Please wait ${retryAfter}s.`);
            return;
        }

        setError(null);
        setLogs([]);
        setCurrentStep('create');
        addLog(`Starting manual enrichment for ${pendingData.ids.length} tracks...`);

        try {
            // STEP 1: CREATE
            const createRes = await createPlaylist.mutateAsync(`_manual-enrich-${Date.now()}`);
            setPlaylistId(createRes.playlistId);
            addLog(`Step 1/4: Created temporary playlist: ${createRes.playlistId}`);
            setCurrentStep('add');

            // Wait more for Spotify propagation
            await new Promise(r => setTimeout(r, 4000));

            // STEP 2: ADD
            const uris = pendingData.ids.map((id: string) => `spotify:track:${id}`);
            await addTracks.mutateAsync({ playlistId: createRes.playlistId, uris });
            addLog(`Step 2/4: Successfully transferred ${uris.length} tracks to playlist.`);
            setCurrentStep('extract');

            // Wait more for propagation
            await new Promise(r => setTimeout(r, 4000));

            // STEP 3: EXTRACT
            const extractRes = await extractData.mutateAsync({ 
                playlistId: createRes.playlistId, 
                ids: pendingData.ids,
                lite: liteMode 
            });
            addLog(`Step 3/4: Harvested metadata for ${extractRes.count} tracks.`);
            if (extractRes.siblings > 0) {
                addLog(`PROJECTION: Filled ${extractRes.siblings} sibling tracks via album propagation!`);
            }
            if (extractRes.missingCount > 0) {
                addLog(`WARNING: ${extractRes.missingCount} tracks were not found in the playlist.`);
            }
            setCurrentStep('delete');

            // STEP 4: DELETE
            await deletePlaylist.mutateAsync(createRes.playlistId);
            addLog(`Step 4/4: Cleaned up temporary playlist.`);
            setCurrentStep('done');
            addLog(`All steps completed successfully!`);

        } catch (e: any) {
            setError(e.message || 'An unexpected error occurred during the enrichment process.');
            addLog(`ERROR: ${e.message}`);
        }
    };

    const reset = () => {
        setCurrentStep('select');
        setPlaylistId(null);
        setError(null);
        setLogs([]);
    };

    if (loadingPending) {
        return (
            <div className="p-8 glass-card flex flex-col items-center justify-center gap-4">
                <Loader2 className="animate-spin text-[#1db954]" size={32} />
                <span className="text-xs font-black uppercase tracking-widest italic opacity-50 text-white">Loading Pending Queue...</span>
            </div>
        );
    }

    const pendingCount = pendingData?.ids?.length || 0;
    const totalPendingCount = pendingData?.totalCount || 0;
    const isLiteCompressionActive = liteMode && entityType === 'track' && totalPendingCount > pendingCount;

    return (
        <div className="glass-card shadow-[0_0_100px_rgba(29,185,84,0.05)] overflow-hidden flex flex-col border-[#1db954]/20 relative">
            <div className="absolute top-0 left-0 w-full h-1 bg-linear-to-r from-transparent via-[#1db954] to-transparent opacity-50" />

            {/* SYTEM ALERT BANNERS */}
            <AnimatePresence>
                {isRateLimited && (
                    <motion.div 
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className="bg-red-500/20 border-b border-red-500/30 p-3 px-6 flex items-center justify-between"
                    >
                        <div className="flex items-center gap-3 text-red-500">
                            <AlertTriangle size={16} className="animate-pulse" />
                            <span className="text-[10px] font-black uppercase tracking-widest italic">Spotify Rate Limit Active</span>
                        </div>
                        <div className="flex items-center gap-2 text-red-500 font-mono text-[10px]">
                            <Clock size={12} />
                            <span>Retry in {retryAfter}s</span>
                        </div>
                    </motion.div>
                )}
                {isEnrichingWorkerBusy && !isRateLimited && (
                    <motion.div 
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className="bg-[#1db954]/10 border-b border-[#1db954]/20 p-3 px-6 flex items-center justify-between"
                    >
                        <div className="flex items-center gap-3 text-[#1db954]">
                            <Activity size={16} className="animate-spin" />
                            <span className="text-[10px] font-black uppercase tracking-widest italic">System Background Worker Active</span>
                        </div>
                        <span className="text-[8px] font-bold text-[#1db954]/60 uppercase italic">Concurrency Shared</span>
                    </motion.div>
                )}
            </AnimatePresence>
            
            <div className="p-8 flex flex-col gap-8">
                <div className="flex items-center justify-between gap-4">
                    <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2 text-[#1db954]">
                            <Zap size={20} />
                            <h3 className="text-xl font-black tracking-tighter uppercase italic text-white line-height-1">Enrichment Lab</h3>
                        </div>
                        <p className="text-[10px] font-bold text-[#a1a1aa] uppercase italic tracking-wider opacity-60">Manual Batch Pipeline (100 items max)</p>
                    </div>

                    <div className="flex items-center gap-2">
                        {currentStep === 'select' && (
                            <button 
                                onClick={handleResetQueue}
                                className="px-3 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 transition-all text-red-500 flex items-center gap-2 border border-red-500/20"
                                title="Purge Enrichment Queue"
                            >
                                <Trash2 size={14} />
                                <span className="text-[9px] font-black uppercase tracking-widest">Purge</span>
                            </button>
                        )}
                        {currentStep !== 'select' && (
                            <button 
                                onClick={reset}
                                className="p-2 rounded-lg bg-white/5 hover:bg-white/10 transition-colors text-[#a1a1aa]"
                                title="Reset Tool"
                            >
                                <RefreshCw size={16} />
                            </button>
                        )}
                    </div>
                </div>

                <div className="flex flex-col gap-6">
                    {currentStep === 'select' && (
                        <motion.div 
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            className="flex flex-col gap-6"
                        >
                            {/* Type Selector & Options */}
                            <div className="flex items-center justify-between gap-6 pb-2">
                                <div className="flex items-center gap-2 bg-black/40 p-1.5 rounded-xl border border-white/5">
                                    {(['track', 'artist', 'album'] as const).map(type => (
                                        <button
                                            key={type}
                                            onClick={() => setEntityType(type)}
                                            className={`px-4 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-widest transition-all ${entityType === type ? 'bg-[#1db954] text-black shadow-[0_5px_15px_rgba(29,185,84,0.3)]' : 'text-[#a1a1aa] hover:text-white'}`}
                                        >
                                            {type}s
                                        </button>
                                    ))}
                                </div>
                                
                                <div className="flex items-center gap-4">
                                    <button 
                                        onClick={() => updateSetting({ key: 'lite_mode', value: (!liteMode).toString() })}
                                        className={`flex items-center gap-2 px-4 py-2 rounded-xl border transition-all ${liteMode ? 'border-[#1db954]/40 bg-[#1db954]/10 text-[#1db954] shadow-[0_0_20px_rgba(29,185,84,0.1)]' : 'border-white/5 bg-white/5 text-[#a1a1aa]'}`}
                                        title="Harvest 1 track per album and propagate metadata to others"
                                    >
                                        <div className={`w-2 h-2 rounded-full ${liteMode ? 'bg-[#1db954] animate-pulse' : 'bg-white/20'}`} />
                                        <span className="text-[9px] font-black uppercase tracking-widest italic">Lite Mode</span>
                                    </button>

                                    <button 
                                        onClick={() => setIncludeFailed(!includeFailed)}
                                        className={`flex items-center gap-2 px-4 py-2 rounded-xl border transition-all ${includeFailed ? 'border-red-500/40 bg-red-500/10 text-red-500 shadow-[0_0_20px_rgba(239,68,68,0.1)]' : 'border-white/5 bg-white/5 text-[#a1a1aa]'}`}
                                    >
                                        <div className={`w-2 h-2 rounded-full ${includeFailed ? 'bg-red-500 animate-pulse' : 'bg-white/20'}`} />
                                        <span className="text-[9px] font-black uppercase tracking-widest italic">Retry Failed</span>
                                    </button>
                                </div>
                            </div>

                            <div className="p-6 rounded-2xl bg-white/5 border border-white/5 flex items-center justify-between gap-4 group hover:bg-white/10 transition-all cursor-default">
                                <div className="flex flex-col gap-1">
                                    <span className={`text-xs font-black uppercase tracking-widest italic ${includeFailed ? 'text-red-500' : 'text-[#1db954]'}`}>
                                        {includeFailed ? 'Ready for Rescue' : 'Ready for Harvest'}
                                    </span>
                                    <div className="flex items-baseline gap-2">
                                        <h4 className="text-2xl font-black tracking-tighter uppercase italic">{pendingCount} {entityType}s</h4>
                                        {isLiteCompressionActive && (
                                            <span className="text-[10px] font-bold text-[#1db954] bg-[#1db954]/10 px-2 py-0.5 rounded-full uppercase italic animate-pulse">
                                                Collapsed from {totalPendingCount} total
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-[10px] font-bold text-[#a1a1aa] uppercase italic max-w-[200px] leading-tight opacity-50">
                                        Manual batching is optimized for **tracks** using the playlist strategy.
                                    </p>
                                </div>
                                <div className={`w-16 h-16 rounded-full flex items-center justify-center group-hover:scale-110 transition-transform ${includeFailed ? 'bg-red-500/20 text-red-500' : 'bg-[#1db954]/20 text-[#1db954] shadow-[0_0_30px_rgba(29,185,84,0.1)]'}`}>
                                    <Database size={32} />
                                </div>
                            </div>

                            <button
                                onClick={handleStart}
                                disabled={pendingCount === 0 || entityType !== 'track'}
                                className={`btn-primary w-full py-5 flex items-center justify-center gap-3 disabled:opacity-30 disabled:grayscale transition-all shadow-[0_20px_40px_rgba(29,185,84,0.15)] group ${includeFailed ? 'bg-red-500 hover:bg-red-600 shadow-red-500/20' : ''}`}
                            >
                                <span className={`text-sm font-black uppercase italic tracking-widest ${includeFailed ? 'text-white' : ''}`}>
                                    {entityType === 'track' ? 'Execute Manual Batch' : `Use Workers for ${entityType}s`}
                                </span>
                                <ArrowRight size={20} className="group-hover:translate-x-1 transition-transform" />
                            </button>
                        </motion.div>
                    )}

                    {currentStep !== 'select' && (
                        <div className="flex flex-col gap-8">
                            {/* Step Progress */}
                            <div className="grid grid-cols-4 gap-2">
                                {(['create', 'add', 'extract', 'delete'] as Step[]).map((s, i) => {
                                    const isActive = currentStep === s;
                                    const isDone = ['add', 'extract', 'delete', 'done'].indexOf(currentStep) > i || currentStep === 'done';
                                    return (
                                        <div key={s} className="flex flex-col gap-2">
                                            <div className={`h-1.5 rounded-full transition-all duration-500 ${isDone ? 'bg-[#1db954]' : isActive ? 'bg-[#1db954] animate-pulse shadow-[0_0_10px_rgba(29,185,84,0.5)]' : 'bg-white/10'}`} />
                                            <span className={`text-[8px] font-black uppercase tracking-tighter text-center italic transition-colors ${isActive || isDone ? 'text-white' : 'text-[#a1a1aa]'}`}>Step {i+1}</span>
                                        </div>
                                    );
                                })}
                            </div>

                            {/* Current Action Status */}
                            <div className="flex flex-col items-center justify-center p-10 py-12 rounded-2xl bg-black/40 border border-white/5 relative overflow-hidden">
                                {error ? (
                                    <motion.div 
                                        initial={{ scale: 0.9, opacity: 0 }}
                                        animate={{ scale: 1, opacity: 1 }}
                                        className="flex flex-col items-center gap-4 text-center"
                                    >
                                        <div className="w-16 h-16 rounded-full bg-red-500/20 flex items-center justify-center text-red-500">
                                            <Ban size={32} />
                                        </div>
                                        <div className="flex flex-col gap-1">
                                            <span className="text-xs font-black uppercase text-red-500 italic tracking-widest">Enrichment Halted</span>
                                            <p className="text-[10px] font-bold text-red-500/60 uppercase italic max-w-[240px] leading-tight">{error}</p>
                                        </div>
                                        <button onClick={reset} className="mt-4 px-6 py-2 rounded-full bg-white/5 hover:bg-white/10 text-xs font-black uppercase tracking-widest transition-all">Retry Process</button>
                                    </motion.div>
                                ) : currentStep === 'done' ? (
                                    <motion.div 
                                        initial={{ scale: 0.9, opacity: 0 }}
                                        animate={{ scale: 1, opacity: 1 }}
                                        className="flex flex-col items-center gap-4 text-center"
                                    >
                                        <div className="w-20 h-20 rounded-full bg-[#1db954]/20 flex items-center justify-center text-[#1db954] shadow-[0_0_50px_rgba(29,185,84,0.1)]">
                                            <CheckCircle2 size={40} strokeWidth={3} />
                                        </div>
                                        <div className="flex flex-col gap-1">
                                            <h4 className="text-2xl font-black uppercase italic tracking-tighter leading-none">Complete!</h4>
                                            <p className="text-[10px] font-bold text-[#a1a1aa] uppercase italic tracking-widest opacity-60">Metadata successfully harvested.</p>
                                        </div>
                                        <button onClick={reset} className="mt-4 px-8 py-3 rounded-full bg-[#1db954] text-black text-xs font-black uppercase tracking-widest hover:scale-105 transition-all">Done</button>
                                    </motion.div>
                                ) : (
                                    <div className="flex flex-col items-center gap-6">
                                        <div className="relative">
                                            <Loader2 className="animate-spin text-[#1db954] opacity-20" size={64} />
                                            <div className="absolute inset-0 flex items-center justify-center">
                                                {currentStep === 'create' && <Play className="text-[#1db954]" size={24} />}
                                                {currentStep === 'add' && <ArrowRight className="text-[#1db954]" size={24} />}
                                                {currentStep === 'extract' && <Database className="text-[#1db954]" size={24} />}
                                                {currentStep === 'delete' && <Trash2 className="text-[#1db954]" size={24} />}
                                            </div>
                                        </div>
                                        <div className="flex flex-col items-center gap-2 text-center">
                                            <span className="text-[10px] font-black uppercase tracking-widest italic text-[#1db954] animate-pulse">
                                                {currentStep === 'create' && 'Initializing Spotify Playlist...'}
                                                {currentStep === 'add' && 'Transferring Tracks to Batch...'}
                                                {currentStep === 'extract' && 'Harvesting Metadata...'}
                                                {currentStep === 'delete' && 'Finalizing & Cleaning Up...'}
                                            </span>
                                            <p className="text-[8px] font-bold text-[#a1a1aa] uppercase italic tracking-widest opacity-40">Please keep this window open</p>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Terminal Logs */}
                            <div className="flex flex-col gap-3">
                                <div className="flex items-center gap-2 text-[#a1a1aa]">
                                    <Activity size={12} />
                                    <span className="text-[9px] font-black uppercase tracking-widest italic opacity-50">Process Log</span>
                                </div>
                                <div className="p-4 rounded-xl bg-black/60 border border-white/5 font-mono text-[9px] flex flex-col gap-1.5 h-[100px] overflow-y-auto no-scrollbar">
                                    {logs.map((log: string, i: number) => (
                                        <div key={i} className="flex gap-2 text-[#a1a1aa]">
                                            <span className="text-[#1db954]/40 shrink-0 select-none">{'>'}</span>
                                            <span className={
                                                log.includes('ERROR') ? 'text-red-400' : 
                                                log.includes('WARNING') ? 'text-yellow-400' : 
                                                log.includes('PROJECTION') ? 'text-blue-400 font-bold' :
                                                ''
                                            }>
                                                {log}
                                            </span>
                                        </div>
                                    ))}
                                    {currentStep !== 'done' && !error && (
                                        <div className="flex items-center gap-1.5 animate-pulse text-[#1db954]/60">
                                            <span className="text-[#1db954]/40 shrink-0">{'>'}</span>
                                            <span>_</span>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
