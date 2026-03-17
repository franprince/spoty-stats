import React, { useRef } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, ChevronLeft, ChevronRight, Music, Clock, Calendar, BarChart3, History, RefreshCcw } from 'lucide-react';
import { useParams, useNavigate } from 'react-router-dom';
import { useArtistAlbums, useArtist } from '../hooks/useSpotifyData';
import { useArtistLocalStats } from '../hooks/useHistoricalStats';
import { useQueryClient } from '@tanstack/react-query';

interface ArtistPageProps {
    token: string;
}

interface SpotifyImage {
    url: string;
    height: number;
    width: number;
}

interface SpotifyArtist {
    name: string;
    images: SpotifyImage[];
    followers: { total: number };
    popularity: number;
    genres: string[];
}

interface LocalStats {
    total_plays: number;
    total_ms: number;
    first_played: string | null;
    last_played: string | null;
    top_tracks: {
        track_id: string;
        track_name: string;
        album_image: string;
        play_count: number;
    }[];
}

interface SpotifyAlbum {
    id: string;
    name: string;
    images: SpotifyImage[];
}

export const ArtistPage: React.FC<ArtistPageProps> = ({ token }) => {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const tracksScrollRef = useRef<HTMLDivElement>(null);
    const albumsScrollRef = useRef<HTMLDivElement>(null);
    const [isRefreshing, setIsRefreshing] = React.useState(false);

    const handleScroll = (ref: React.RefObject<HTMLDivElement | null>, direction: 'left' | 'right') => {
        if (ref.current) {
            const scrollAmount = direction === 'left' ? -400 : 400;
            ref.current.scrollBy({ left: scrollAmount, behavior: 'smooth' });
        }
    };

    const { data: artist, isLoading: loadingArtist } = useArtist(token, id || '') as { data: SpotifyArtist | undefined, isLoading: boolean };

    const artistName = artist?.name || '';
    const { data: localStats, isLoading: loadingStats } = useArtistLocalStats(token, id, artistName) as { data: LocalStats | undefined, isLoading: boolean };
    const { data: albums } = useArtistAlbums(token, id || '') as { data: { items: SpotifyAlbum[] } | undefined };

    const handleForceRefresh = async () => {
        if (!id || isRefreshing) return;
        setIsRefreshing(true);
        try {
            const res = await fetch(`/api/artist-stats?id=${id}&force_refresh=true`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (res.ok) {
                // Invalidate all queries related to this artist
                await queryClient.invalidateQueries({ queryKey: ['artist', token, id] });
                await queryClient.invalidateQueries({ queryKey: ['artist-top-tracks', token, id] });
                await queryClient.invalidateQueries({ queryKey: ['artist-albums', token, id] });
                await queryClient.invalidateQueries({ queryKey: ['artist-local-stats', token, id] });
            }
        } catch (e) {
            console.error('Failed to refresh artist data:', e);
        } finally {
            setIsRefreshing(false);
        }
    };

    const formatDate = (dateStr: string | null) => {
        if (!dateStr) return 'Never';
        return new Date(dateStr).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    };

    const formatTime = (dateStr: string | null) => {
        if (!dateStr) return '';
        return new Date(dateStr).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    };

    if (loadingArtist || !artist) {
        return (
            <div className="flex items-center justify-center min-h-[calc(100vh-var(--header-height))]">
                <div className="text-2xl font-black animate-pulse uppercase tracking-widest italic text-[#1db954]">Loading Artist...</div>
            </div>
        );
    }

    return (
        <div className="min-h-[calc(100vh-var(--header-height))] w-full flex flex-col pt-8 pb-20">
            <div className="app-container px-4 md:px-12 max-w-[1600px] mx-auto w-full">
                <motion.div
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    className="flex items-center justify-between mb-12"
                >
                    <button
                        onClick={() => navigate('/dashboard')}
                        className="btn-primary !h-12 !px-6 !text-sm flex items-center gap-2"
                    >
                        <ArrowLeft size={18} />
                        <span>Return to Dashboard</span>
                    </button>
                </motion.div>

                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex flex-col gap-12 w-full"
                >
                    {/* Header Section */}
                    <div className="flex flex-col md:flex-row items-center gap-8 md:gap-12 pb-12 border-b border-white/5">
                        <div className="relative shrink-0 group">
                            <img
                                src={artist.images?.[0]?.url}
                                alt={artist.name}
                                className="w-48 h-48 md:w-64 md:h-64 rounded-full object-cover shadow-2xl transition-transform duration-700 group-hover:scale-105"
                            />
                            <div className="absolute inset-0 ring-4 ring-[#1db954]/20 rounded-full" />
                        </div>
                        <div className="flex flex-col gap-4 text-center md:text-left">
                            <h1 className="text-5xl md:text-7xl lg:text-8xl font-black text-white tracking-tighter uppercase italic leading-none">
                                {artist.name}
                            </h1>
                            <div className="flex flex-wrap items-center justify-center md:justify-start gap-4 mt-2">
                                {artist.followers?.total != null && (
                                    <div className="px-4 py-1.5 rounded-full bg-white/5 border border-white/10 text-[10px] font-black uppercase tracking-widest text-[#a1a1aa] italic">
                                        {artist.followers.total.toLocaleString()} FOLLOWERS
                                    </div>
                                )}
                                {artist.popularity != null && (
                                    <div className="px-4 py-1.5 rounded-full bg-white/5 border border-white/10 text-[10px] font-black uppercase tracking-widest text-[#a1a1aa] italic">
                                        POPULARITY: {(artist.popularity / 10).toFixed(1)}/10
                                    </div>
                                )}
                                <button
                                    onClick={handleForceRefresh}
                                    disabled={isRefreshing}
                                    className="px-4 py-1.5 rounded-full bg-[#1db954]/10 border border-[#1db954]/20 text-[10px] font-black uppercase tracking-widest text-[#1db954] italic hover:bg-[#1db954]/20 transition-all flex items-center gap-2 group disabled:opacity-50"
                                >
                                    <RefreshCcw size={12} className={`${isRefreshing ? 'animate-spin' : 'group-hover:rotate-180 transition-transform duration-500'}`} />
                                    <span>{isRefreshing ? 'Refreshing...' : 'Refresh Information'}</span>
                                </button>
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-col gap-16">
                        {/* Stats Grid */}
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                            <div className="glass-card p-6 flex flex-col gap-2 bg-[#1db954]/5 border-[#1db954]/20">
                                <BarChart3 size={20} className="text-[#1db954]" />
                                <div className="text-3xl font-black text-white leading-none mt-2">
                                    {loadingStats ? '...' : (localStats?.total_plays ? `${localStats.total_plays} times` : '0 times')}
                                </div>
                                <div className="text-[10px] font-black text-[#1db954] uppercase tracking-widest italic">Stream Count</div>
                            </div>
                            <div className="glass-card p-6 flex flex-col gap-2 bg-[#1db954]/5 border-[#1db954]/20">
                                <Clock size={20} className="text-[#1db954]" />
                                <div className="text-3xl font-black text-white leading-none mt-2">
                                    {loadingStats ? '...' : (() => {
                                        const ms = localStats?.total_ms || 0;
                                        const totalMinutes = Math.floor(ms / 60000);
                                        const days = Math.floor(totalMinutes / (24 * 60));
                                        const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
                                        const minutes = totalMinutes % 60;
                                        
                                        const parts = [];
                                        if (days > 0) parts.push(`${days}d`);
                                        if (hours > 0) parts.push(`${hours}h`);
                                        if (minutes > 0 || parts.length === 0) parts.push(`${minutes}m`);
                                        
                                        return parts.join(' ');
                                    })()}
                                </div>
                                <div className="text-[10px] font-black text-[#1db954] uppercase tracking-widest italic">Time Streamed</div>
                            </div>
                            <div className="glass-card p-6 flex flex-col gap-2">
                                <Calendar size={20} className="text-[#a1a1aa]" />
                                <div className="text-lg font-black text-white leading-tight mt-2">
                                    {formatDate(localStats?.first_played ?? null)}
                                </div>
                                <div className="text-[9px] font-black text-[#a1a1aa] uppercase tracking-widest italic">First Streamed {formatTime(localStats?.first_played ?? null)}</div>
                            </div>
                            <div className="glass-card p-6 flex flex-col gap-2">
                                <History size={20} className="text-[#a1a1aa]" />
                                <div className="text-lg font-black text-white leading-tight mt-2">
                                    {formatDate(localStats?.last_played ?? null)}
                                </div>
                                <div className="text-[9px] font-black text-[#a1a1aa] uppercase tracking-widest italic">Last Streamed {formatTime(localStats?.last_played ?? null)}</div>
                            </div>
                        </div>

                        {artist.genres?.length > 0 && (
                            <div className="flex flex-col gap-6">
                                <h3 className="text-2xl font-black tracking-tighter uppercase italic">Genres</h3>
                                <div className="flex flex-wrap gap-2">
                                    {artist.genres.map((genre) => (
                                        <span key={genre} className="px-5 py-2 rounded-full bg-[#1db954]/10 text-[#1db954] border border-[#1db954]/20 text-[10px] font-black uppercase tracking-widest italic shadow-lg">
                                            {genre}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Top Tracks */}
                        <div className="flex flex-col gap-6">
                            <div className="flex items-center justify-between">
                                <h3 className="text-3xl font-black tracking-tighter uppercase italic flex items-center gap-3">
                                    <Music className="text-[#1db954]" />
                                    <span>Top Played Tracks</span>
                                </h3>
                                <div className="hidden md:flex items-center gap-2">
                                    <button onClick={() => handleScroll(tracksScrollRef, 'left')} className="w-10 h-10 rounded-full bg-white/5 flex items-center justify-center hover:bg-white/10 transition-colors">
                                        <ChevronLeft size={20} />
                                    </button>
                                    <button onClick={() => handleScroll(tracksScrollRef, 'right')} className="w-10 h-10 rounded-full bg-white/5 flex items-center justify-center hover:bg-white/10 transition-colors">
                                        <ChevronRight size={20} />
                                    </button>
                                </div>
                            </div>
                            <div className="relative">
                                <div 
                                    ref={tracksScrollRef} 
                                    className="flex overflow-x-auto gap-6 pb-6 scroll-smooth no-scrollbar"
                                    style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                                >
                                    {(localStats?.top_tracks || []).map((track) => (
                                        <div key={track.track_id + track.track_name} className="flex flex-col gap-4 items-center min-w-[200px] max-w-[200px] group cursor-default">
                                            <div className="relative w-full aspect-square overflow-hidden rounded-2xl shadow-xl transition-transform duration-500 group-hover:scale-105">
                                                <img 
                                                    src={track.album_image || 'https://via.placeholder.com/200?text=No+Image'} 
                                                    alt={track.track_name} 
                                                    className="w-full h-full object-cover" 
                                                />
                                                <div className="absolute top-3 right-3 px-2 py-1 bg-black/80 backdrop-blur-md rounded-lg border border-white/10 text-[10px] font-black text-white uppercase italic">
                                                    {track.play_count} PLAYS
                                                </div>
                                                <div className="absolute inset-0 ring-1 ring-inset ring-white/10 rounded-2xl" />
                                            </div>
                                            <p className="font-black text-sm text-center text-white truncate group-hover:text-[#1db954] transition-colors w-full px-2 leading-tight uppercase italic" title={track.track_name}>
                                                {track.track_name}
                                            </p>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>

                        {/* Top Albums */}
                        <div className="flex flex-col gap-6">
                            <div className="flex items-center justify-between">
                                <h3 className="text-3xl font-black tracking-tighter uppercase italic flex items-center gap-3">
                                    <BarChart3 className="text-[#1db954]" />
                                    <span>Top Albums</span>
                                </h3>
                                <div className="hidden md:flex items-center gap-2">
                                    <button onClick={() => handleScroll(albumsScrollRef, 'left')} className="w-10 h-10 rounded-full bg-white/5 flex items-center justify-center hover:bg-white/10 transition-colors">
                                        <ChevronLeft size={20} />
                                    </button>
                                    <button onClick={() => handleScroll(albumsScrollRef, 'right')} className="w-10 h-10 rounded-full bg-white/5 flex items-center justify-center hover:bg-white/10 transition-colors">
                                        <ChevronRight size={20} />
                                    </button>
                                </div>
                            </div>
                            <div className="relative">
                                <div 
                                    ref={albumsScrollRef} 
                                    className="flex overflow-x-auto gap-6 pb-6 scroll-smooth no-scrollbar"
                                    style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                                >
                                    {albums?.items?.map((album) => (
                                        <div key={album.id} className="flex flex-col gap-4 items-center min-w-[200px] max-w-[200px] group cursor-default">
                                            <div className="relative w-full aspect-square overflow-hidden rounded-2xl shadow-xl transition-transform duration-500 group-hover:scale-105">
                                                <img 
                                                    src={album.images?.[0]?.url} 
                                                    alt={album.name} 
                                                    className="w-full h-full object-cover" 
                                                />
                                                <div className="absolute inset-0 ring-1 ring-inset ring-white/10 rounded-2xl" />
                                            </div>
                                            <p className="font-black text-sm text-center text-white truncate group-hover:text-[#1db954] transition-colors w-full px-2 leading-tight uppercase italic" title={album.name}>
                                                {album.name}
                                            </p>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>
                </motion.div>
            </div>
        </div>
    );
};
