import React, { useRef } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import { useParams, useNavigate } from 'react-router-dom';
import { useArtistTopTracks, useArtistAlbums, useArtist } from '../hooks/useSpotifyData';
import { useArtistLocalStats, useEveryNoiseGenres } from '../hooks/useHistoricalStats';

interface ArtistPageProps {
    token: string;
}

export const ArtistPage: React.FC<ArtistPageProps> = ({ token }) => {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const tracksScrollRef = useRef<HTMLDivElement>(null);
    const albumsScrollRef = useRef<HTMLDivElement>(null);

    const handleScroll = (ref: React.RefObject<HTMLDivElement | null>, direction: 'left' | 'right') => {
        if (ref.current) {
            const scrollAmount = direction === 'left' ? -400 : 400;
            ref.current.scrollBy({ left: scrollAmount, behavior: 'smooth' });
        }
    };

    // In a real scenario we might need the artist name for some queries, 
    // but the ID should be enough for Spotify's API. 
    // We'll fetch the artist details first to get the name for other queries.
    const { data: artist, isLoading: loadingArtist } = useArtist(token, id || '');

    // We only enable these queries once we have the artist name
    const artistName = artist?.name || '';

    // Market could be passed or fetched from profile, but undefined works for many cases
    const { data: localStats, isLoading: loadingStats } = useArtistLocalStats(token, artistName);
    const { data: everyNoise } = useEveryNoiseGenres(token, id || '', artistName);
    const { data: topTracks } = useArtistTopTracks(token, artistName, undefined);
    const { data: albums } = useArtistAlbums(token, id || '');

    const formatDate = (dateStr: string | null) => {
        if (!dateStr) return 'Never';
        return new Date(dateStr).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    };

    const formatTime = (dateStr: string | null) => {
        if (!dateStr) return '';
        return new Date(dateStr).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    }

    if (loadingArtist || !artist) {
        return (
            <div className="flex-center" style={{ minHeight: '100vh' }}>
                <div className="text-2xl font-bold animate-pulse">Loading Artist...</div>
            </div>
        );
    }

    return (
        <div style={{ minHeight: '100vh', padding: '2rem 1rem' }}>
            <div className="app-container" style={{ maxWidth: '1600px' }}>
                <motion.div
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    className="flex-between w-full"
                    style={{ marginBottom: '2rem' }}
                >
                    <button
                        onClick={() => navigate('/dashboard')}
                        className="pill-tab flex-center gap-sm"
                        style={{ border: 'none', background: 'rgba(255,255,255,0.05)' }}
                    >
                        <ArrowLeft size={20} />
                        Back to Dashboard
                    </button>
                </motion.div>

                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex-col gap-xl w-full"
                >
                    {/* Header Section */}
                    <div className="flex-center gap-xl mobile-stack-center" style={{ justifyContent: 'flex-start', paddingBottom: '2rem', borderBottom: '1px solid rgba(255, 255, 255, 0.1)' }}>
                        <img
                            src={artist.images?.[0]?.url}
                            alt={artist.name}
                            className="img-circle"
                            style={{ width: '220px', height: '220px', objectFit: 'cover', boxShadow: '0 12px 48px rgba(0,0,0,0.5)' }}
                        />
                        <div className="flex-col gap-sm">
                            <h1 className="text-6xl font-black text-white" style={{ letterSpacing: '-0.02em', textShadow: '0 4px 12px rgba(0,0,0,0.5)', textAlign: 'center' }}>
                                {artist.name}
                            </h1>
                            <div className="text-muted text-base flex-center gap-sm mt-3 flex-wrap" style={{ justifyContent: 'center' }}>
                                {artist.followers?.total != null && (
                                    <span className="badge bg-black bg-opacity-40 border border-zinc-700 text-white" style={{ padding: '0.5em 1.2em', fontSize: '0.9rem' }}>
                                        {artist.followers.total.toLocaleString()} followers
                                    </span>
                                )}
                                {artist.popularity != null && (
                                    <span className="badge bg-black bg-opacity-40 border border-zinc-700 text-white" style={{ padding: '0.5em 1.2em', fontSize: '0.9rem' }}>
                                        Popularity: {(artist.popularity / 10).toFixed(1)}/10
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="flex-col gap-xl">
                        {/* Stats Grid */}
                        <div className="artist-stats-grid" style={{ marginBottom: '3rem' }}>
                            <div className="glass-card flex-col gap-xs" style={{ padding: '1.5rem', background: 'rgba(29, 185, 84, 0.05)', borderColor: 'rgba(29, 185, 84, 0.2)' }}>
                                <div className="text-2xl font-bold text-[#1db954]">
                                    {loadingStats ? '...' : (localStats?.total_plays ? `${localStats.total_plays}x` : '0x')}
                                </div>
                                <div className="text-xs font-semibold text-muted uppercase tracking-wider">Stream Count</div>
                            </div>
                            <div className="glass-card flex-col gap-xs" style={{ padding: '1.5rem', background: 'rgba(29, 185, 84, 0.05)', borderColor: 'rgba(29, 185, 84, 0.2)' }}>
                                <div className="text-2xl font-bold text-[#1db954]">
                                    {loadingStats ? '...' : (localStats?.total_minutes ? `${localStats.total_minutes}m` : '0m')}
                                </div>
                                <div className="text-xs font-semibold text-muted uppercase tracking-wider">Time Streamed</div>
                            </div>
                            <div className="glass-card flex-col gap-xs" style={{ padding: '1.5rem' }}>
                                <div className="text-lg font-bold text-white">
                                    {formatDate(localStats?.first_played)}
                                </div>
                                <div className="text-xs font-semibold text-muted tracking-wide mt-1">first streamed at {formatTime(localStats?.first_played) || '--:--'}</div>
                            </div>
                            <div className="glass-card flex-col gap-xs" style={{ padding: '1.5rem' }}>
                                <div className="text-lg font-bold text-white">
                                    {formatDate(localStats?.last_played)}
                                </div>
                                <div className="text-xs font-semibold text-muted tracking-wide mt-1">last streamed at {formatTime(localStats?.last_played) || '--:--'}</div>
                            </div>
                        </div>

                        {(artist.genres?.length > 0 || everyNoise?.genres?.length > 0) && (
                            <div className="flex-col gap-md mb-10">
                                <h3 className="text-2xl font-bold text-white">Genres</h3>

                                {artist.genres?.length > 0 && (
                                    <div className="flex-center gap-sm flex-wrap" style={{ justifyContent: 'flex-start' }}>
                                        {artist.genres.map((genre: string) => (
                                            <span key={genre} className="badge bg-[#1db954] bg-opacity-20 text-[#1db954] border border-[#1db954] border-opacity-30 px-4 py-2 rounded-full text-sm font-semibold capitalize tracking-wide">
                                                {genre}
                                            </span>
                                        ))}
                                    </div>
                                )}

                                {everyNoise?.genres?.length > 0 && (
                                    <div className="flex-col gap-sm mt-4 p-5 rounded-xl border border-purple-500 border-opacity-20" style={{ background: 'rgba(168, 85, 247, 0.05)' }}>
                                        <span className="text-xs text-purple-400 uppercase tracking-widest font-bold">Every Noise At Once Discovery</span>
                                        <div className="flex-center gap-sm flex-wrap" style={{ justifyContent: 'flex-start' }}>
                                            {everyNoise.genres.map((genre: string) => (
                                                <span key={`en_${genre}`} className="badge bg-purple-500 bg-opacity-20 text-purple-300 border border-purple-500 border-opacity-30 px-3 py-1.5 rounded-full text-xs font-semibold capitalize tracking-wide">
                                                    {genre}
                                                </span>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* Top Tracks */}
                        <div className="flex-col gap-md" style={{ marginBottom: '4rem' }}>
                            <div className="flex-between">
                                <h3 className="text-2xl font-bold text-white">Top Tracks</h3>
                                <div className="flex-center gap-sm hide-on-mobile">
                                    <button onClick={() => handleScroll(tracksScrollRef, 'left')} className="scroll-btn">
                                        <ChevronLeft size={20} className="text-white" />
                                    </button>
                                    <button onClick={() => handleScroll(tracksScrollRef, 'right')} className="scroll-btn">
                                        <ChevronRight size={20} className="text-white" />
                                    </button>
                                </div>
                            </div>
                            <div className="relative">
                                <div ref={tracksScrollRef} className="horizontal-scroll" style={{ gap: '1.5rem', paddingBottom: '1rem', scrollBehavior: 'smooth' }}>
                                    {topTracks?.items?.map((track: any) => (
                                        <div key={track.id} className="flex-col gap-xs group interactive" style={{ minWidth: '180px', maxWidth: '180px' }}>
                                            <div style={{ overflow: 'hidden', borderRadius: '8px', marginBottom: '0.5rem', boxShadow: '0 4px 12px rgba(0,0,0,0.2)' }}>
                                                <img src={track.album?.images?.[0]?.url} alt={track.name} className="img-square" style={{ width: '180px', height: '180px', transition: 'transform 0.4s cubic-bezier(0.4, 0, 0.2, 1)', objectFit: 'cover' }} />
                                            </div>
                                            <p className="font-bold text-base text-white truncate group-hover:text-[#1db954] transition-colors" title={track.name}>{track.name}</p>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>

                        {/* Top Albums */}
                        <div className="flex-col gap-md mb-8">
                            <div className="flex-between">
                                <h3 className="text-2xl font-bold text-white">Top Albums</h3>
                                <div className="flex-center gap-sm hide-on-mobile">
                                    <button onClick={() => handleScroll(albumsScrollRef, 'left')} className="scroll-btn">
                                        <ChevronLeft size={20} className="text-white" />
                                    </button>
                                    <button onClick={() => handleScroll(albumsScrollRef, 'right')} className="scroll-btn">
                                        <ChevronRight size={20} className="text-white" />
                                    </button>
                                </div>
                            </div>
                            <div className="relative">
                                <div ref={albumsScrollRef} className="horizontal-scroll" style={{ gap: '1.5rem', paddingBottom: '1rem', scrollBehavior: 'smooth' }}>
                                    {albums?.items?.map((album: any) => (
                                        <div key={album.id} className="flex-col gap-xs group interactive" style={{ minWidth: '180px', maxWidth: '180px' }}>
                                            <div style={{ overflow: 'hidden', borderRadius: '8px', marginBottom: '0.5rem', boxShadow: '0 4px 12px rgba(0,0,0,0.2)' }}>
                                                <img src={album.images?.[0]?.url} alt={album.name} className="img-square" style={{ width: '180px', height: '180px', transition: 'transform 0.4s cubic-bezier(0.4, 0, 0.2, 1)', objectFit: 'cover' }} />
                                            </div>
                                            <p className="font-bold text-base text-white truncate group-hover:text-[#1db954] transition-colors" title={album.name}>{album.name}</p>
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
