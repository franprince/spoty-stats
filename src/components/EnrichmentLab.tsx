import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
    usePendingEnrichment, useManualEnrichmentSteps, useSettings, useSystemStatus,
    useMissingArtists, useEnqueueProxyTracks, useScanEnrichment, useProcessDirectBatch,
    useEnqueueManualIds, useProcessIndividualArtists, useAuditLogs
} from '../hooks/useHistoricalStats';
import { Zap, Play, CheckCircle2, Loader2, Trash2, Database, ArrowRight, RefreshCw, AlertTriangle, Clock, User, LayoutGrid, Info } from 'lucide-react';

interface EnrichmentLabProps {
    token: string;
}

interface MissingArtist {
    id: string;
    name: string;
    image: string | null;
    genres: string | null;
    proxy_track_id: string | null;
}

interface MissingArtistsResponse {
    artists: MissingArtist[];
}

type Step = 'select' | 'create' | 'add' | 'extract' | 'delete' | 'done';

export const EnrichmentLab: React.FC<EnrichmentLabProps> = ({ token }) => {
    const [entityType, setEntityType] = useState<'track' | 'artist' | 'album'>('track');
    const [throttledCount, setThrottledCount] = useState(15);
    const [includeFailed, setIncludeFailed] = useState(true);
    const { settings, updateSetting } = useSettings(token);
    const liteMode = settings.lite_mode !== 'false'; // Default to true if not set
    
    const { data: pendingData, isLoading: loadingPending, refetch: refetchPending } = usePendingEnrichment(token, entityType, includeFailed, liteMode);
    const { createPlaylist, addTracks, extractData, deletePlaylist } = useManualEnrichmentSteps(token);
    const { data: systemStatus } = useSystemStatus(token);
    const { mutate: scanMetadata, isPending: isScanning } = useScanEnrichment(token);
    const { mutateAsync: processDirectBatch, isPending: isProcessingDirect } = useProcessDirectBatch(token);
    const { mutateAsync: processIndividual, isPending: isProcessingIndividual } = useProcessIndividualArtists(token);
    const { mutateAsync: enqueueManualIds, isPending: isEnqueuingManual } = useEnqueueManualIds(token);

    const [currentStep, setCurrentStep] = useState<Step>('select');
    const [playlistId, setPlaylistId] = useState<string | null>(null);
    const [logs, setLogs] = useState<string[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [isHarvestFailed, setIsHarvestFailed] = useState(false);
    const [manualIdsText, setManualIdsText] = useState('');
    const [activeTab, setActiveTab] = useState<'playlist' | 'missing'>('playlist');

    const { data: missingArtistsData, isLoading: loadingMissing, refetch: refetchMissing } = useMissingArtists(token);
    const enqueueProxy = useEnqueueProxyTracks(token);
    const { data: auditLogData } = useAuditLogs(token);

    // Determine system state
    const isRateLimited = systemStatus?.workers?.rate_limited;
    const retryAfter = systemStatus?.workers?.retry_after || 0;

    const handleScan = async () => {
        try {
            scanMetadata(liteMode);
            addLog(`Scan complete. Check the queue for new missing metadata.`);
        } catch (e) {
            setError('Failed to scan for metadata.');
            addLog(`ERROR: Failed to scan for metadata.`);
        }
    };

    const handleManualEnqueue = async () => {
        if (!manualIdsText.trim()) return;
        
        setError(null);
        const ids = manualIdsText
            .split(/[\n,]/)
            .map((s: string) => s.trim())
            .filter((s: string) => s.length > 0)
            .map((s: string) => s.includes(':') ? s.split(':').pop()! : s);

        if (ids.length === 0) return;

        try {
            // Detect if user pasted a different type of URI
            let actualType = entityType;
            const firstId = manualIdsText.split(/[\n,]/)[0]?.trim();
            if (firstId) {
                if (firstId.startsWith('spotify:track:')) actualType = 'track';
                else if (firstId.startsWith('spotify:artist:')) actualType = 'artist';
                else if (firstId.startsWith('spotify:album:')) actualType = 'album';
            }

            if (actualType !== entityType) {
                if (!confirm(`You seem to be enqueuing ${actualType}s while the category is set to ${entityType}s. Continue enqueuing as ${actualType}s?`)) return;
            }

            await enqueueManualIds({ ids, type: actualType });
            setManualIdsText('');
            addLog(`Successfully enqueued ${ids.length} ${actualType}s.`);
            addLog(`NEXT STEP: Switch to the "${actualType}" category and click "Initialize Harvest" to process them.`);
        } catch (e: any) {
            setError('Failed to enqueue IDs.');
            addLog(`ERROR: Failed to enqueue IDs.`);
        }
    };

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
        
        if (isRateLimited) {
            const retryAfterTime = systemStatus?.workers?.retry_after || 0;
            setError(`System is currently Rate Limited by Spotify. Please wait ${retryAfterTime}s.`);
            return;
        }

        setError(null);
        setLogs([]);

        if (entityType !== 'track') {
            // DIRECT BATCH STRATEGY (Artists/Albums)
            setCurrentStep('extract');
            addLog(`Starting manual batch enrichment for ${pendingData.ids.length} ${entityType}s...`);
            try {
                const res = await processDirectBatch({ type: entityType, ids: pendingData.ids });
                addLog(`Step 3/4: Successfully processed ${res.processed} ${entityType}s.`);
                setCurrentStep('done');
                addLog(`All steps completed successfully!`);
            } catch (err: any) {
                const msg = err instanceof Error ? err.message : 'Batch processing failed.';
                setError(msg);
                addLog(`ERROR: ${msg}`);
            }
            return;
        }

        // PLAYLIST STRATEGY (Tracks)
        addLog(`Starting manual enrichment for ${pendingData.ids.length} tracks...`);
        setCurrentStep('create');

        let currentPlaylistId: string | null = null;

        try {
            // STEP 1: CREATE
            const createRes = await createPlaylist.mutateAsync(`_manual-enrich-${Date.now()}`);
            currentPlaylistId = createRes.playlistId;
            setPlaylistId(createRes.playlistId);
            addLog(`Step 1/4: Created temporary playlist: ${createRes.playlistId}`);
            
            // Wait for Spotify propagation
            await new Promise(r => setTimeout(r, 4000));
            setCurrentStep('add');

            // STEP 2: ADD (BATCHED BY 100)
            const uris = pendingData.ids.map((id: string) => `spotify:track:${id}`);
            const ADD_BATCH_SIZE = 100;
            for (let i = 0; i < uris.length; i += ADD_BATCH_SIZE) {
                const batch = uris.slice(i, i + ADD_BATCH_SIZE);
                await addTracks.mutateAsync({ playlistId: createRes.playlistId, uris: batch });
                addLog(`Step 2/4: Successfully transferred ${i + batch.length}/${uris.length} tracks to playlist.`);
            }
            
            setCurrentStep('extract');

            // Wait 20 seconds for propagation (per user request)
            addLog(`SYSTEM: Waiting 20s for Spotify consistency...`);
            await new Promise(r => setTimeout(r, 20000));

            // STEP 3: EXTRACT (BATCHED BY 50)
            const EXTRACT_BATCH_SIZE = 50;
            let totalHarvested = 0;
            for (let i = 0; i < pendingData.ids.length; i += EXTRACT_BATCH_SIZE) {
                const batchIds = pendingData.ids.slice(i, i + EXTRACT_BATCH_SIZE);
                const extractRes = await extractData.mutateAsync({ 
                    playlistId: createRes.playlistId, 
                    ids: batchIds,
                    lite: liteMode 
                });
                totalHarvested += extractRes.count;
                addLog(`Step 3/4: Harvested metadata for ${totalHarvested}/${pendingData.ids.length} tracks.`);
                
                if (extractRes.missingCount > 0) {
                    addLog(`WARNING: ${extractRes.missingCount} tracks from this batch were not found. Continuing...`);
                }
            }
            
            setCurrentStep('delete');

            // STEP 4: DELETE
            await deletePlaylist.mutateAsync(createRes.playlistId);
            setPlaylistId(null);
            addLog(`Step 4/4: Cleaned up temporary playlist.`);
            setCurrentStep('done');
            addLog(`All steps completed successfully!`);

        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : 'An unexpected error occurred during the enrichment process.';
            setError(msg);
            addLog(`ERROR: ${msg}`);
            if (currentPlaylistId) {
                setIsHarvestFailed(true);
            }
        }
    };

    const handleRetryHarvest = async () => {
        if (!playlistId || !pendingData?.ids) return;
        setError(null);
        setIsHarvestFailed(false);
        addLog('RETRY: Harvesting metadata again...');
        try {
            const extractRes = await extractData.mutateAsync({ 
                playlistId, 
                ids: pendingData.ids,
                lite: liteMode 
            });
            addLog(`Step 3/4 (RETRY): Harvested metadata for ${extractRes.count} tracks.`);
            if (extractRes.missingCount > 0) {
                addLog(`WARNING: Still missing ${extractRes.missingCount} tracks. You can try again or cleanup.`);
                if (extractRes.rawData) {
                    addLog(`RAW API ITEM: ${JSON.stringify(extractRes.rawData)}`);
                }
                setIsHarvestFailed(true);
                return;
            }
            // Proceed to delete if all good
            setCurrentStep('delete');
            await deletePlaylist.mutateAsync(playlistId);
            setPlaylistId(null);
            addLog(`Step 4/4: Cleaned up temporary playlist.`);
            setCurrentStep('done');
            addLog(`All steps completed successfully!`);
        } catch (err: any) {
            setError(err.message);
            setIsHarvestFailed(true);
        }
    };

    const handleManualCleanup = async () => {
        if (!playlistId) return;
        try {
            await deletePlaylist.mutateAsync(playlistId);
            addLog('MANUAL CLEANUP: Playlist removed. Resetting lab.');
            setPlaylistId(null);
            setIsHarvestFailed(false);
            setCurrentStep('select');
            setError(null);
        } catch (err: any) {
            setError('Cleanup failed: ' + err.message);
        }
    };

    const reset = () => {
        setCurrentStep('select');
        setPlaylistId(null);
        setIsHarvestFailed(false);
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

            </AnimatePresence>
            
            <div className="p-8 flex flex-col gap-8">
                <div className="flex flex-col gap-6">
                    <div className="flex items-center justify-between gap-4">
                        <div className="flex flex-col gap-1">
                            <div className="flex items-center gap-2 text-[#1db954]">
                                <Zap size={20} />
                                <h3 className="text-xl font-black tracking-tighter uppercase italic text-white line-height-1">Enrichment Lab</h3>
                            </div>
                            <p className="text-[10px] font-bold text-[#a1a1aa] uppercase italic tracking-wider opacity-60">Manual Batch Pipeline (100 items max)</p>
                        </div>

                        <div className="flex items-center gap-2">
                            {currentStep === 'select' && activeTab === 'playlist' && (
                                <div className="flex items-center gap-2">
                                    <button 
                                        onClick={handleScan}
                                        disabled={isScanning}
                                        className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-2 border ${isScanning ? 'bg-white/5 border-white/10 text-white/20' : 'bg-[#1db954]/10 hover:bg-[#1db954]/20 text-[#1db954] border-[#1db954]/20'}`}
                                        title="Scan for missing metadata"
                                    >
                                        <RefreshCw size={14} className={isScanning ? 'animate-spin' : ''} />
                                        <span className="text-[9px] font-black uppercase tracking-widest">{isScanning ? 'Scanning...' : 'Scan Now'}</span>
                                    </button>

                                    <button 
                                        onClick={handleResetQueue}
                                        className="px-3 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 transition-all text-red-500 flex items-center gap-2 border border-red-500/20"
                                        title="Purge Enrichment Queue"
                                    >
                                        <Trash2 size={14} />
                                        <span className="text-[9px] font-black uppercase tracking-widest">Purge</span>
                                    </button>
                                </div>
                            )}
                            {currentStep !== 'select' && (
                                <button 
                                    onClick={reset}
                                    className="p-2 rounded-lg bg-white/5 hover:bg-white/10 transition-colors text-[#a1a1aa]"
                                    title="Reset Tool"
                                >
                                    <RefreshCw size={14} />
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Tab Switcher */}
                    <div className="flex gap-2 p-1 bg-white/5 rounded-xl border border-white/10 w-fit">
                        <button
                            onClick={() => setActiveTab('playlist')}
                            className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2 ${activeTab === 'playlist' ? 'bg-[#1db954] text-black shadow-[0_0_20px_rgba(29,185,84,0.3)]' : 'text-white/40 hover:text-white/70 hover:bg-white/5'}`}
                        >
                            <LayoutGrid size={14} />
                            Playlist Enricher
                        </button>
                        <button
                            onClick={() => setActiveTab('missing')}
                            className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2 ${activeTab === 'missing' ? 'bg-[#1db954] text-black shadow-[0_0_20px_rgba(29,185,84,0.3)]' : 'text-white/40 hover:text-white/70 hover:bg-white/5'}`}
                        >
                            <User size={14} />
                            Missing Artists
                            {missingArtistsData?.artists?.length > 0 && (
                                <span className="bg-black/20 text-black px-1.5 rounded-full text-[8px] font-bold">{missingArtistsData.artists.length}</span>
                            )}
                        </button>
                    </div>
                </div>

                {activeTab === 'playlist' ? (
                    <div className="flex flex-col gap-8">
                        {/* SELECT STEP */}
                        {currentStep === 'select' && (
                            <motion.div 
                                initial={{ opacity: 0, y: 10 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="flex flex-col gap-6"
                            >
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div className="p-6 rounded-2xl bg-white/5 border border-white/10 flex flex-col gap-4">
                                        <div className="flex items-center justify-between">
                                            <div className="flex items-center gap-3">
                                                <div className="w-10 h-10 rounded-xl bg-[#1db954]/20 flex items-center justify-center text-[#1db954]">
                                                    <Database size={20} />
                                                </div>
                                                <div className="flex flex-col">
                                                    <span className="text-[10px] font-black uppercase tracking-widest text-[#1db954] italic">Current Queue</span>
                                                    <h4 className="text-xl font-black text-white italic tracking-tighter">PENDING ITEMS</h4>
                                                </div>
                                            </div>
                                            <div className="text-right">
                                                <div className="text-2xl font-black text-white italic">{pendingCount}</div>
                                                <div className="text-[8px] font-bold text-white/40 uppercase tracking-widest">Showing chunk</div>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-2">
                                            {(['track', 'artist', 'album'] as const).map(t => (
                                                <button
                                                    key={t}
                                                    onClick={() => setEntityType(t)}
                                                    className={`flex-1 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-widest transition-all border ${entityType === t ? 'bg-[#1db954]/20 border-[#1db954] text-[#1db954]' : 'bg-white/5 border-white/10 text-white/30 hover:text-white/60'}`}
                                                >
                                                    {t}s
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <div className="p-6 rounded-2xl bg-white/5 border border-white/10 flex flex-col gap-4">
                                        <div className="flex items-center gap-3">
                                            <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${liteMode ? 'bg-[#1db954]/20 text-[#1db954]' : 'bg-white/10 text-white/40'}`}>
                                                <Zap size={20} />
                                            </div>
                                            <div className="flex flex-col">
                                                <span className="text-[10px] font-black uppercase tracking-widest text-white/40 italic">Optimization</span>
                                                <h4 className="text-xl font-black text-white italic tracking-tighter">LITE MODE</h4>
                                            </div>
                                            <button 
                                                onClick={() => updateSetting({ key: 'lite_mode', value: (!liteMode).toString() })}
                                                className={`ml-auto px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest transition-all ${liteMode ? 'bg-[#1db954] text-black' : 'bg-white/10 text-white/50'}`}
                                            >
                                                {liteMode ? 'ENABLED' : 'DISABLED'}
                                            </button>
                                        </div>
                                        <p className="text-[9px] font-medium text-white/50 italic leading-relaxed">
                                            {liteMode 
                                                ? "Smart Propagation active: Only one track per album is fetched to maximize coverage and minimize rate limits."
                                                : "Lite Mode is OFF: Every track will be fetched individually via the playlist strategy."}
                                        </p>
                                    </div>
                                </div>

                                {isLiteCompressionActive && (
                                    <div className="bg-[#1db954]/5 border border-[#1db954]/20 p-4 rounded-xl flex items-center justify-between">
                                        <div className="flex items-center gap-3 text-[#1db954]">
                                            <CheckCircle2 size={16} />
                                            <span className="text-[10px] font-black uppercase tracking-wider italic">Lite Mode Efficiency: {totalPendingCount - pendingCount} redundant fetches skipped!</span>
                                        </div>
                                    </div>
                                )}

                                <div className="flex flex-col gap-3">
                                    <div className="flex items-center gap-2">
                                        <input 
                                            type="checkbox" 
                                            id="include-failed" 
                                            checked={includeFailed} 
                                            onChange={(e) => setIncludeFailed(e.target.checked)}
                                            className="w-3 h-3 rounded border-white/10 bg-white/5 accent-[#1db954]"
                                        />
                                        <label htmlFor="include-failed" className="text-[10px] font-black uppercase tracking-widest text-white/40 italic cursor-pointer hover:text-white/60">Include previously failed items</label>
                                    </div>
                                    
                                    <button 
                                        onClick={handleStart}
                                        disabled={pendingCount === 0 || isRateLimited || isScanning || isProcessingDirect}
                                        className="w-full py-4 rounded-2xl bg-[#1db954] hover:bg-[#1ed760] disabled:opacity-50 disabled:cursor-not-allowed transition-all text-black font-black uppercase tracking-[0.2em] italic flex items-center justify-center gap-3 shadow-[0_20px_40px_rgba(29,185,84,0.2)] transform hover:-translate-y-1 active:translate-y-0"
                                    >
                                        {isScanning || isProcessingDirect ? (
                                            <>
                                                <Loader2 size={20} className="animate-spin" />
                                                Processing Batch...
                                            </>
                                        ) : entityType === 'track' ? (
                                            <>
                                                <Play size={20} fill="currentColor" />
                                                Initialize Playlist Harvest
                                            </>
                                        ) : (
                                            <>
                                                <Zap size={20} />
                                                Enrich {entityType}s Direct
                                            </>
                                        )}
                                    </button>
                                    
                                    {entityType === 'artist' && (
                                        <div className="flex flex-col gap-4 w-full">
                                            <div className="bg-black/20 rounded-xl p-4 border border-white/5">
                                                <div className="flex justify-between items-center mb-2">
                                                    <span className="text-[10px] font-black uppercase tracking-widest text-white/60 italic">Quantity to Process</span>
                                                    <span className="text-[10px] font-black text-amber-500 italic">{throttledCount} Artists</span>
                                                </div>
                                                <input 
                                                    type="range" 
                                                    min="1" 
                                                    max={Math.min(pendingCount, 100)} 
                                                    value={throttledCount} 
                                                    onChange={(e) => setThrottledCount(parseInt(e.target.value))}
                                                    className="w-full h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-amber-500"
                                                />
                                                <div className="flex justify-between mt-1 text-[8px] font-bold text-white/20 uppercase">
                                                    <span>1</span>
                                                    <span>{Math.min(pendingCount, 100)}</span>
                                                </div>
                                            </div>

                                            <button 
                                                onClick={async () => {
                                                    if (!pendingData?.ids) return;
                                                    if (isRateLimited) {
                                                        const retryAfterTime = systemStatus?.workers?.retry_after || 0;
                                                        setError(`System is currently Rate Limited. Wait ${retryAfterTime}s.`);
                                                        return;
                                                    }
                                                    setError(null);
                                                    setLogs([]);
                                                    setCurrentStep('extract');
                                                    
                                                    const idsToProcess = pendingData.ids.slice(0, throttledCount);
                                                    addLog(`Starting SLOW individual enrichment for ${idsToProcess.length} artists... (5s delay between requests)`);
                                                    
                                                    try {
                                                        const res = await processIndividual(idsToProcess);
                                                        addLog(`Successfully processed ${res.processed} artists individually.`);
                                                        setCurrentStep('done');
                                                    } catch (err: any) {
                                                        const msg = err instanceof Error ? err.message : 'Individual processing failed.';
                                                        setError(msg);
                                                        addLog(`ERROR: ${msg}`);
                                                    }
                                                }}
                                                disabled={pendingCount === 0 || isRateLimited || isScanning || isProcessingDirect || isProcessingIndividual}
                                                className="w-full py-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 hover:bg-amber-500/20 disabled:opacity-30 disabled:cursor-not-allowed transition-all text-amber-500 font-black uppercase tracking-widest italic flex flex-col items-center justify-center gap-1 group shadow-lg"
                                            >
                                                <div className="flex items-center gap-2">
                                                    {isProcessingIndividual ? <Loader2 size={18} className="animate-spin" /> : <Clock size={18} />}
                                                    <span className="text-[12px]">Throttled Individual Fetch</span>
                                                </div>
                                                <span className="text-[9px] opacity-40 group-hover:opacity-100 transition-opacity uppercase">
                                                    STRICT 5S DELAY PER ARTIST
                                                </span>
                                            </button>
                                        </div>
                                    )}

                                    {entityType !== 'track' && (
                                        <p className="text-[9px] text-center font-bold text-[#1db954] uppercase italic tracking-widest opacity-70 italic">Artist/Album enrichment now uses direct batching</p>
                                    )}
                                </div>

                                {/* MANUAL ENTRY SECTION */}
                                <div className="mt-8 pt-8 border-t border-white/5">
                                    <div className="bg-white/5 border border-white/10 rounded-2xl p-6">
                                        <div className="flex items-center gap-3 mb-4">
                                            <div className="p-2 rounded-lg bg-[#1db954]/10 text-[#1db954]">
                                                <Database size={16} />
                                            </div>
                                            <div>
                                                <h3 className="text-[10px] font-black uppercase tracking-widest italic text-white/90">Manual ID Entry</h3>
                                                <p className="text-[8px] font-bold text-white/40 uppercase tracking-wider italic">Bulk enqueue Spotify {entityType} IDs (comma or newline separated)</p>
                                            </div>
                                        </div>

                                        <div className="flex flex-col gap-3">
                                            <textarea
                                                value={manualIdsText}
                                                onChange={(e) => setManualIdsText(e.target.value)}
                                                placeholder={entityType === 'track' ? "Paste track IDs or URIs here...\n20mpQabqb1ULJzVpwDiZWn\nspotify:track:20mpQabqb1ULJzVpwDiZWn" : `Paste ${entityType} IDs here...`}
                                                className="w-full h-24 bg-black/40 border border-white/10 rounded-xl p-3 text-[10px] font-mono text-white/80 placeholder:text-white/10 focus:border-[#1db954]/50 focus:ring-1 focus:ring-[#1db954]/50 transition-all outline-none resize-none"
                                            />
                                            
                                            <div className="flex justify-end">
                                                <button
                                                    onClick={handleManualEnqueue}
                                                    disabled={!manualIdsText.trim() || isEnqueuingManual}
                                                    className="px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed transition-all border border-white/10 hover:border-white/20 text-white font-black uppercase tracking-widest text-[9px] italic flex items-center gap-2"
                                                >
                                                    {isEnqueuingManual ? (
                                                        <>
                                                            <Loader2 size={12} className="animate-spin" />
                                                            Adding...
                                                        </>
                                                    ) : (
                                                        <>
                                                            <CheckCircle2 size={12} />
                                                            Add to Enrichment Queue
                                                        </>
                                                    )}
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </motion.div>
                        )}

                        {/* WORK STEPS */}
                        {currentStep !== 'select' && currentStep !== 'done' && (
                            <div className="flex flex-col gap-8">
                                <div className="grid grid-cols-4 gap-2">
                                    {(['create', 'add', 'extract', 'delete'] as const).map((s, idx) => {
                                        const isDone = ['add', 'extract', 'delete', 'done'].indexOf(currentStep) > idx;
                                        const isCurrent = currentStep === s;
                                        return (
                                            <div key={s} className="flex flex-col gap-2">
                                                <div className={`h-1.5 rounded-full transition-all duration-500 ${isDone ? 'bg-[#1db954]' : isCurrent ? 'bg-[#1db954] animate-pulse' : 'bg-white/10'}`} />
                                                <span className={`text-[8px] font-black uppercase tracking-widest italic text-center ${isCurrent ? 'text-[#1db954]' : 'text-white/20'}`}>{s}</span>
                                            </div>
                                        );
                                    })}
                                </div>

                                <div className="p-8 rounded-2xl bg-white/5 border border-white/10 flex flex-col items-center justify-center gap-6 min-h-[300px] relative overflow-hidden">
                                    <div className="absolute inset-0 bg-[#1db954]/5 animate-pulse" />
                                    {!isHarvestFailed && <Loader2 className="animate-spin text-[#1db954] relative" size={48} strokeWidth={3} />}
                                    <div className="flex flex-col items-center gap-2 relative">
                                        <h4 className="text-2xl font-black text-white italic tracking-tighter uppercase">
                                            {isHarvestFailed ? 'Harvest Interrupted' : `Processing Step ${['create', 'add', 'extract', 'delete'].indexOf(currentStep) + 1}/4`}
                                        </h4>
                                        <p className="text-[10px] font-bold text-[#1db954] uppercase italic tracking-[0.2em]">
                                            {isHarvestFailed ? 'Tracks missing in playlist' : `${currentStep} in progress...`}
                                        </p>
                                        
                                        {isHarvestFailed && (
                                            <div className="flex gap-4 mt-6 relative z-10">
                                                <button 
                                                    onClick={handleRetryHarvest}
                                                    className="px-6 py-3 rounded-lg bg-[#1db954] text-black text-[10px] font-black uppercase tracking-widest italic hover:bg-[#1ed760] transition-all flex items-center gap-2 shadow-lg"
                                                >
                                                    <RefreshCw size={14} className={extractData.isPending ? 'animate-spin' : ''} />
                                                    Retry Harvest
                                                </button>
                                                <button 
                                                    onClick={handleManualCleanup}
                                                    className="px-6 py-3 rounded-lg bg-red-500/20 text-red-500 border border-red-500/30 text-[10px] font-black uppercase tracking-widest italic hover:bg-red-500/30 transition-colors flex items-center gap-2 shadow-lg"
                                                >
                                                    <Trash2 size={14} className={deletePlaylist.isPending ? 'animate-spin' : ''} />
                                                    Manual Cleanup
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* DONE STEP */}
                        {currentStep === 'done' && (
                            <motion.div 
                                initial={{ scale: 0.9, opacity: 0 }}
                                animate={{ scale: 1, opacity: 1 }}
                                className="flex flex-col gap-8 items-center justify-center min-h-[400px]"
                            >
                                <div className="w-24 h-24 rounded-full bg-[#1db954] flex items-center justify-center text-black shadow-[0_0_60px_rgba(29,185,84,0.4)]">
                                    <CheckCircle2 size={48} strokeWidth={3} />
                                </div>
                                <div className="flex flex-col items-center gap-2 text-center">
                                    <h4 className="text-4xl font-black text-white italic tracking-tighter uppercase">Harvest Complete</h4>
                                    <p className="text-sm font-bold text-[#1db954] uppercase italic tracking-[0.3em]">Metadata Successfully Processed</p>
                                </div>
                                <button 
                                    onClick={reset}
                                    className="px-8 py-3 rounded-full bg-white/5 hover:bg-white/10 text-white font-black uppercase tracking-widest text-[10px] italic border border-white/10 transition-all font-bold"
                                >
                                    Return to Lab
                                </button>
                            </motion.div>
                        )}

                        {/* PERSISTENT ACTIVITY LOG */}
                        {(logs.length > 0 || (auditLogData?.logs?.length ?? 0) > 0) && (
                            <div className="flex flex-col gap-4">
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <h5 className="text-[10px] font-black uppercase tracking-widest text-white italic">Enrichment Activity</h5>
                                        <div className="w-1.5 h-1.5 rounded-full bg-[#1db954] animate-pulse" />
                                    </div>
                                    <span className="text-[8px] font-bold text-white/20 uppercase italic tracking-widest">Persistent Audit Log</span>
                                </div>
                                <div className="p-6 rounded-2xl bg-black/40 border border-white/10 font-mono text-[10px] leading-relaxed max-h-[300px] overflow-y-auto flex flex-col gap-2 custom-scrollbar">
                                    {/* Show transient logs first (live feedback) */}
                                    {logs.map((log, i) => (
                                        <div key={`transient-${i}`} className={`flex gap-3 ${log.includes('ERROR') ? 'text-red-400' : log.includes('WARNING') ? 'text-yellow-400' : 'text-[#1db954]/70'}`}>
                                            <span className="opacity-40 select-none">[*]</span>
                                            <span className="font-bold underline italic tracking-tighter uppercase text-[8px] opacity-50">LIVE</span>
                                            <span>{log}</span>
                                        </div>
                                    ))}
                                    
                                    {/* Show persistent audit logs */}
                                    {auditLogData?.logs?.map((log: any) => (
                                        <div key={log.id} className={`flex gap-3 ${log.status === 'failed' ? 'text-red-400/80' : 'text-white/60'}`}>
                                            <span className="opacity-40 select-none">[{new Date(log.created_at).toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })}]</span>
                                            <span className={`px-1.5 py-0.5 rounded-[4px] text-[7px] font-black uppercase italic tracking-widest border ${log.status === 'success' ? 'bg-[#1db954]/10 border-[#1db954]/20 text-[#1db954]' : 'bg-red-500/10 border-red-500/20 text-red-500'}`}>
                                                {log.status}
                                            </span>
                                            <span className="text-white/20 font-bold uppercase text-[8px] tracking-tighter">{log.entity_type}:{log.entity_id}</span>
                                            <span>{log.message || `${log.action} ${log.status}`}</span>
                                        </div>
                                    ))}
                                    
                                    {logs.length === 0 && (!auditLogData?.logs || auditLogData.logs.length === 0) && (
                                        <div className="py-8 text-center text-white/10 italic font-bold uppercase tracking-widest text-[10px]">
                                            No recent activity found in database
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        {error && (
                            <motion.div 
                                initial={{ opacity: 0, scale: 0.95 }}
                                animate={{ opacity: 1, scale: 1 }}
                                className="p-6 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-500 flex items-start gap-4"
                            >
                                <AlertTriangle size={20} className="mt-0.5 shrink-0" />
                                <div className="flex flex-col gap-1">
                                    <span className="text-[10px] font-black uppercase tracking-widest italic">Process Interrupted</span>
                                    <p className="text-xs font-bold italic leading-relaxed">{error}</p>
                                    <button 
                                        onClick={() => setError(null)}
                                        className="mt-2 text-[8px] font-black uppercase tracking-widest underline decoration-red-500/30 hover:decoration-red-500"
                                    >
                                        Dismiss Error
                                    </button>
                                </div>
                            </motion.div>
                        )}
                    </div>
                ) : (
                    <div className="flex flex-col gap-6">
                        <div className="bg-[#1db954]/5 border border-[#1db954]/20 p-4 rounded-xl flex items-start gap-4">
                            <Info size={16} className="text-[#1db954] mt-1 shrink-0" />
                            <div className="flex flex-col gap-1">
                                <span className="text-[10px] font-black uppercase tracking-widest text-[#1db954] italic">Artist Data Strategy</span>
                                <p className="text-[10px] font-medium text-white/50 italic leading-relaxed font-bold">
                                    Spotify doesn't allow batching artists via Playlists. To enrich an artist without metadata, we find a "Proxy Track" in your database and enqueue it. 
                                    When that track is harvested (manually or via worker), its artist information is simultaneously captured or enqueued.
                                </p>
                            </div>
                        </div>

                        {loadingMissing ? (
                            <div className="py-20 flex flex-col items-center gap-4 text-white/20">
                                <Loader2 className="animate-spin" size={32} />
                                <span className="text-[10px] font-black uppercase tracking-widest italic font-bold">Finding survivors...</span>
                            </div>
                        ) : (
                            <div className="flex flex-col gap-6">
                                <div className="flex items-center justify-between">
                                    <div className="flex flex-col">
                                        <h4 className="text-xl font-black text-white italic tracking-tighter uppercase">Missing Metadata</h4>
                                        <p className="text-[9px] font-bold text-white/40 uppercase tracking-widest italic">{missingArtistsData?.artists?.length || 0} artists need attention</p>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button 
                                            onClick={() => refetchMissing()}
                                            className="p-2 rounded-lg bg-white/5 hover:bg-white/10 transition-colors text-white/40 hover:text-white"
                                            title="Refresh List"
                                        >
                                            <RefreshCw size={14} className={loadingMissing ? 'animate-spin' : ''} />
                                        </button>
                                        <div className="flex items-center gap-2">
                                            <button 
                                                onClick={async () => {
                                                    const artistIds = missingArtistsData?.artists?.map((a: any) => a.id).filter((id: string) => !!id);
                                                    if (artistIds && artistIds.length > 0) {
                                                        await enqueueManualIds({ ids: artistIds, type: 'artist' });
                                                        refetchMissing();
                                                        refetchPending();
                                                        addLog(`Enqueued ${artistIds.length} artists directly for metadata enrichment.`);
                                                        addLog(`NEXT STEP: Switch to "ARTIST" category above to process them.`);
                                                    }
                                                }}
                                                disabled={!missingArtistsData?.artists?.length || isEnqueuingManual}
                                                className="px-4 py-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-500 text-[10px] font-black uppercase tracking-widest italic hover:bg-amber-500/20 transition-colors disabled:opacity-50"
                                            >
                                                {isEnqueuingManual ? 'ENQUEUING...' : 'ENQUEUE ARTISTS DIRECTLY'}
                                            </button>

                                            <button 
                                                onClick={async () => {
                                                    const idsToEnqueue = (missingArtistsData as MissingArtistsResponse)?.artists
                                                            ?.filter((a: MissingArtist) => a.proxy_track_id)
                                                            ?.map((a: MissingArtist) => a.proxy_track_id as string);
                                                            
                                                        if (idsToEnqueue && idsToEnqueue.length > 0) {
                                                            await enqueueProxy.mutateAsync(idsToEnqueue);
                                                            refetchMissing();
                                                            refetchPending();
                                                            addLog(`Enqueued ${idsToEnqueue.length} proxy tracks for artist enrichment.`);
                                                        }
                                                }}
                                                disabled={!missingArtistsData?.artists?.some((a: any) => a.proxy_track_id) || enqueueProxy.isPending}
                                                className="px-4 py-2 rounded-lg bg-[#1db954] text-black text-[10px] font-black uppercase tracking-widest italic hover:bg-[#1ed760] transition-colors disabled:opacity-50 font-bold"
                                            >
                                                {enqueueProxy.isPending ? 'ENQUEUING...' : 'ENQUEUE PROXY TRACKS'}
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-2xl bg-white/5 border border-white/10 overflow-hidden">
                                    <table className="w-full text-left border-collapse">
                                        <thead>
                                            <tr className="border-b border-white/10 bg-white/5">
                                                <th className="px-6 py-4 text-[9px] font-black uppercase tracking-widest text-white/40 italic">Artist</th>
                                                <th className="px-6 py-4 text-[9px] font-black uppercase tracking-widest text-white/40 italic">Missing Fields</th>
                                                <th className="px-6 py-4 text-[9px] font-black uppercase tracking-widest text-white/40 italic">Proxy Track</th>
                                                <th className="px-6 py-4 text-[9px] font-black uppercase tracking-widest text-white/40 italic text-right">Action</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-white/10">
                                            {missingArtistsData?.artists?.map((artist: MissingArtist) => (
                                                <tr key={artist.id} className="hover:bg-white/[0.02] transition-colors group">
                                                    <td className="px-6 py-4">
                                                        <div className="flex flex-col">
                                                            <span className="text-sm font-black text-white italic tracking-tighter uppercase">{artist.name}</span>
                                                            <span className="text-[8px] font-mono text-white/20 uppercase tracking-tighter">{artist.id}</span>
                                                        </div>
                                                    </td>
                                                    <td className="px-6 py-4">
                                                        <div className="flex gap-2">
                                                            {!artist.image && <span className="px-2 py-0.5 rounded bg-red-500/10 text-red-500 text-[8px] font-black uppercase italic tracking-widest border border-red-500/20 font-bold">IMAGE</span>}
                                                        </div>
                                                    </td>
                                                    <td className="px-6 py-4">
                                                        {artist.proxy_track_id ? (
                                                            <span className="text-[10px] font-mono text-[#1db954] opacity-50 group-hover:opacity-100 transition-opacity font-bold">
                                                                {artist.proxy_track_id}
                                                            </span>
                                                        ) : (
                                                            <span className="text-[10px] font-black uppercase italic text-red-500/40 font-bold">NO TRACK FOUND</span>
                                                        )}
                                                    </td>
                                                     <td className="px-6 py-4 text-right">
                                                         <div className="flex gap-2 justify-end">
                                                            <button 
                                                                disabled={isProcessingIndividual}
                                                                onClick={async () => {
                                                                    await processIndividual([artist.id]);
                                                                    refetchMissing();
                                                                    refetchPending();
                                                                }}
                                                                title="Direct Fetch metadata"
                                                                className="p-2 rounded-lg bg-amber-500/10 text-amber-500 hover:bg-amber-500 hover:text-black transition-all"
                                                            >
                                                                <Zap size={14} className={isProcessingIndividual ? 'animate-pulse' : ''} />
                                                            </button>
                                                            
                                                            <button 
                                                                disabled={!artist.proxy_track_id || enqueueProxy.isPending}
                                                                onClick={async () => {
                                                                    if (artist.proxy_track_id) {
                                                                        await enqueueProxy.mutateAsync([artist.proxy_track_id]);
                                                                        addLog(`Enqueued proxy track ${artist.proxy_track_id} for ${artist.name}`);
                                                                        refetchMissing();
                                                                        refetchPending();
                                                                    }
                                                                }}
                                                                title="Enqueue proxy track"
                                                                className={`p-2 rounded-lg transition-all ${artist.proxy_track_id ? 'bg-[#1db954]/10 text-[#1db954] hover:bg-[#1db954]' : 'bg-white/5 text-white/10 cursor-not-allowed'}`}
                                                            >
                                                                <ArrowRight size={14} className={artist.proxy_track_id ? 'group-hover:text-black transition-colors' : ''} />
                                                            </button>
                                                         </div>
                                                     </td>
                                                </tr>
                                            ))}
                                            {missingArtistsData?.artists?.length === 0 && (
                                                <tr>
                                                    <td colSpan={4} className="px-6 py-12 text-center">
                                                        <div className="flex flex-col items-center gap-3 text-white/20">
                                                            <CheckCircle2 size={32} />
                                                            <span className="text-[10px] font-black uppercase tracking-[0.2em] italic font-bold">All artists are fully enriched</span>
                                                        </div>
                                                    </td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};
