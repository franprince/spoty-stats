import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { SpotifyToolsClient, type SpotifyArtist, type SpotifyTrack, type SpotifyAlbum } from '../../lib/spotify-tools';
import { Search, Music, Check, ArrowRight, ExternalLink, RefreshCcw } from 'lucide-react';

interface SavedPlaylist {
    id: string;
    name: string;
    url: string;
    ownerId: string;
}

interface DiscographyMakerProps {
    token: string;
}

export default function DiscographyMaker({ token }: DiscographyMakerProps) {
    const [client] = useState(new SpotifyToolsClient(token));
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState<SpotifyArtist[]>([]);
    const [selectedArtist, setSelectedArtist] = useState<SpotifyArtist | null>(null);
    const [isSearching, setIsSearching] = useState(false);
    const [isCreating, setIsCreating] = useState(false);
    const [statusMsg, setStatusMsg] = useState('');
    const [errorMsg, setErrorMsg] = useState('');
    const [playlistUrl, setPlaylistUrl] = useState('');
    const [savedPlaylists, setSavedPlaylists] = useState<SavedPlaylist[]>([]);
    const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>('new');
    const [currentUserId, setCurrentUserId] = useState<string | null>(null);

    const [includeGroups, setIncludeGroups] = useState<string[]>(['album', 'single']);
    const [step, setStep] = useState<'search' | 'confirm_albums' | 'creating' | 'success'>('search');
    const [allAlbums, setAllAlbums] = useState<SpotifyAlbum[]>([]);
    const [selectedAlbumIds, setSelectedAlbumIds] = useState<Set<string>>(new Set());

    useEffect(() => {
        const init = async () => {
            try {
                const user = await client.getCurrentUser();
                setCurrentUserId(user.id);
                
                const res = await fetch(`/api/playlists?ownerId=${user.id}`, {
                    headers: { 'Authorization': `Bearer ${token}` }
                });
                if (res.ok) {
                    const playlists = await res.json();
                    setSavedPlaylists(playlists);
                }
            } catch (err) {
                console.error('[DiscographyMaker] Init error:', err);
            }
        };
        init();
    }, [client, token]);

    const handleReset = () => {
        setSelectedArtist(null);
        setSearchResults([]);
        setSearchQuery('');
        setPlaylistUrl('');
        setStatusMsg('');
        setErrorMsg('');
        setStep('search');
        setAllAlbums([]);
        setSelectedAlbumIds(new Set());
    };

    const handleSearch = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!searchQuery.trim()) return;
        
        setIsSearching(true);
        setErrorMsg('');
        try {
            const results = await client.searchArtist(searchQuery);
            setSearchResults(results);
            setSelectedArtist(null);
            setStep('search');
        } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Error searching artist.');
        } finally {
            setIsSearching(false);
        }
    };

    const toggleGroup = (group: string) => {
        setIncludeGroups(prev => 
            prev.includes(group) ? prev.filter(g => g !== group) : [...prev, group]
        );
    };

    const handleFetchAlbums = async () => {
        if (!selectedArtist) return;
        setIsCreating(true);
        setStatusMsg('Fetching albums...');
        setErrorMsg('');
        try {
            const albums = await client.getArtistAlbums(selectedArtist.id, includeGroups.join(','));
            setAllAlbums(albums);
            setSelectedAlbumIds(new Set(albums.map(a => a.id)));
            setStep('confirm_albums');
        } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Error fetching albums.');
        } finally {
            setIsCreating(false);
        }
    };

    const toggleAlbum = (id: string) => {
        const next = new Set(selectedAlbumIds);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        setSelectedAlbumIds(next);
    };

    const handleCreatePlaylist = async () => {
        if (!selectedArtist || selectedAlbumIds.size === 0) return;

        setStep('creating');
        setIsCreating(true);
        setStatusMsg('Compiling tracks...');
        setErrorMsg('');

        try {
            const albumsToProcess = allAlbums.filter(a => selectedAlbumIds.has(a.id));
            setStatusMsg(`Fetching tracks from ${albumsToProcess.length} albums...`);
            
            const albumTracksPromises = albumsToProcess.map(async (album: SpotifyAlbum) => {
                try {
                    const tracks = await client.getAlbumTracks(album.id);
                    return tracks
                        .filter((t: SpotifyTrack) => t.uri && t.uri.startsWith('spotify:track:'))
                        .map((t: SpotifyTrack) => t.uri);
                } catch (err) {
                    console.warn(`Failed for album ${album.name}:`, err);
                    return [];
                }
            });
            
            const tracksPerAlbum = await Promise.all(albumTracksPromises);
            let allTrackUris = tracksPerAlbum.flat();
            allTrackUris = Array.from(new Set(allTrackUris));
            
            if (allTrackUris.length === 0) {
                throw new Error('No tracks found in selected albums.');
            }

            let targetPlaylistId = selectedPlaylistId;

            if (selectedPlaylistId === 'new') {
                setStatusMsg('Creating new playlist...');
                const title = `${selectedArtist.name} Discography`;
                const desc = `Selected discography of ${selectedArtist.name}, automatically generated via SpotyStats.`;
                const playlist = await client.createPlaylist(title, desc);
                targetPlaylistId = playlist.id;

                let ownerId = currentUserId;
                if (!ownerId) {
                    const user = await client.getCurrentUser();
                    ownerId = user.id;
                    setCurrentUserId(ownerId);
                }

                const newSaved: SavedPlaylist = {
                    id: playlist.id,
                    name: playlist.name,
                    url: playlist.external_urls.spotify,
                    ownerId: ownerId!
                };
                
                await fetch('/api/playlists', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
                    body: JSON.stringify(newSaved)
                });

                setSavedPlaylists(prev => [...prev, newSaved]);
                setPlaylistUrl(playlist.external_urls.spotify);
            } else {
                const existing = savedPlaylists.find(p => p.id === selectedPlaylistId);
                if (existing) {
                    setPlaylistUrl(existing.url);
                }
            }

            setStatusMsg(`Adding ${allTrackUris.length} tracks...`);
            await client.addTracksToPlaylist(targetPlaylistId, allTrackUris);
            setStep('success');
            setStatusMsg('');
        } catch (err) {
            console.error('Error:', err);
            setErrorMsg(err instanceof Error ? err.message : 'Error updating playlist.');
            setStep('confirm_albums');
        } finally {
            setIsCreating(false);
        }
    };

    return (
        <div className="w-full max-w-2xl px-4 py-8">
            <div className="glass-card p-10 flex flex-col gap-8 shadow-2xl relative overflow-hidden">
                <div className="absolute top-0 left-0 w-full h-2 bg-linear-to-r from-[#1db954] to-[#1ed760]" />
                
                <div className="flex flex-col gap-2">
                    <h1 className="text-4xl font-black tracking-tighter uppercase italic bg-linear-to-r from-white to-white/60 bg-clip-text text-transparent">Discography Maker</h1>
                    <p className="text-[#a1a1aa] font-bold uppercase tracking-widest text-xs italic">
                        Generate full artist playlists in seconds
                    </p>
                </div>

                {step === 'search' && (
                    <div className="flex flex-col gap-8">
                        <form onSubmit={handleSearch} className="flex flex-col gap-4">
                            <div className="relative group">
                                <input 
                                    type="text" 
                                    className="w-full h-14 pl-14 pr-6 bg-black/40 border-2 border-white/5 rounded-2xl text-white font-bold text-sm focus:border-[#1db954] transition-all outline-hidden placeholder:text-white/20"
                                    placeholder="Which artist defines your soul today?" 
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                />
                                <Search className="absolute left-5 top-1/2 -translate-y-1/2 text-white/20 group-focus-within:text-[#1db954] transition-colors" size={24} />
                            </div>
                            <button 
                                type="submit" 
                                className="btn-primary w-full h-14 flex items-center justify-center gap-2 text-sm"
                                disabled={isSearching || isCreating}
                            >
                                {isSearching ? <RefreshCcw className="animate-spin" size={20} /> : <span>Find Artist</span>}
                            </button>
                        </form>

                        {errorMsg && (
                            <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-red-500 text-xs font-black uppercase tracking-widest italic text-center">
                                {errorMsg}
                            </div>
                        )}

                        <AnimatePresence>
                            {searchResults.length > 0 && !isCreating && !playlistUrl && (
                                <motion.div 
                                    initial={{ opacity: 0, scale: 0.95 }}
                                    animate={{ opacity: 1, scale: 1 }}
                                    exit={{ opacity: 0, scale: 0.95 }}
                                    className="flex flex-col gap-8"
                                >
                                    <div className="flex flex-col gap-2 max-h-[300px] overflow-y-auto pr-2 no-scrollbar">
                                        {searchResults.map(artist => (
                                            <div 
                                                key={artist.id} 
                                                className={`group flex items-center gap-4 p-4 rounded-2xl cursor-pointer border-2 transition-all ${selectedArtist?.id === artist.id ? 'bg-[#1db954]/10 border-[#1db954]' : 'bg-white/5 border-transparent hover:bg-white/10'}`}
                                                onClick={() => setSelectedArtist(artist)}
                                            >
                                                <div className="relative shrink-0 w-14 h-14">
                                                    {artist.images.length > 0 ? (
                                                        <img src={artist.images[0].url} alt={artist.name} className="w-full h-full rounded-full object-cover shadow-lg" />
                                                    ) : (
                                                        <div className="w-full h-full rounded-full bg-white/10 flex items-center justify-center">
                                                            <Music size={24} className="text-white/20" />
                                                        </div>
                                                    )}
                                                    <div className="absolute inset-0 ring-1 ring-inset ring-white/10 rounded-full" />
                                                </div>
                                                <div className="flex flex-col min-w-0">
                                                    <p className={`font-black uppercase italic tracking-widest truncate ${selectedArtist?.id === artist.id ? 'text-[#1db954]' : 'text-white'}`}>
                                                        {artist.name}
                                                    </p>
                                                    <p className="text-[10px] font-bold text-[#a1a1aa] uppercase tracking-widest">Selected Artist</p>
                                                </div>
                                                {selectedArtist?.id === artist.id && <Check className="ml-auto text-[#1db954]" size={24} strokeWidth={3} />}
                                            </div>
                                        ))}
                                    </div>

                                    {selectedArtist && (
                                        <div className="p-8 rounded-3xl bg-black/40 border border-white/5 flex flex-col gap-8">
                                            <div className="flex flex-col gap-4">
                                                <h3 className="text-sm font-black text-[#1db954] uppercase tracking-[0.2em] italic">1. Select Album Types</h3>
                                                <div className="grid grid-cols-2 gap-4">
                                                    {['album', 'single', 'compilation', 'appears_on'].map(group => (
                                                        <button 
                                                            key={group} 
                                                            onClick={() => toggleGroup(group)}
                                                            className={`flex items-center gap-3 p-4 rounded-xl border-2 transition-all text-xs font-black uppercase tracking-widest italic ${includeGroups.includes(group) ? 'bg-[#1db954]/10 border-[#1db954] text-[#1db954]' : 'bg-white/5 border-transparent text-[#a1a1aa] hover:bg-white/10'}`}
                                                        >
                                                            <div className={`w-4 h-4 rounded-sm border-2 flex items-center justify-center transition-colors ${includeGroups.includes(group) ? 'bg-[#1db954] border-[#1db954]' : 'border-white/20'}`}>
                                                                {includeGroups.includes(group) && <Check size={12} strokeWidth={4} className="text-black" />}
                                                            </div>
                                                            {group.replace('_', ' ')}
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>

                                            <div className="flex flex-col gap-4">
                                                <h3 className="text-sm font-black text-[#1db954] uppercase tracking-[0.2em] italic">2. Destination Playlist</h3>
                                                <div className="relative group">
                                                    <select 
                                                        className="w-full h-14 pl-5 pr-12 bg-black/40 border-2 border-white/5 rounded-xl text-white font-bold text-sm appearance-none cursor-pointer focus:border-[#1db954] transition-all outline-hidden"
                                                        value={selectedPlaylistId} 
                                                        onChange={(e) => setSelectedPlaylistId(e.target.value)}
                                                    >
                                                        <option value="new">+ CREATE NEW PLAYLIST</option>
                                                        {savedPlaylists.map(p => (
                                                            <option key={p.id} value={p.id}>{p.name}</option>
                                                        ))}
                                                    </select>
                                                    <div className="absolute right-5 top-1/2 -translate-y-1/2 pointer-events-none text-[#a1a1aa] group-hover:text-white transition-colors">
                                                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                                            <path d="m6 9 6 6 6-6"/>
                                                        </svg>
                                                    </div>
                                                </div>
                                            </div>

                                            <button 
                                                className="btn-primary w-full h-16 flex items-center justify-center gap-3 text-base shadow-[0_20px_40px_rgba(29,185,84,0.2)] hover:shadow-[0_25px_50px_rgba(29,185,84,0.3)]"
                                                onClick={handleFetchAlbums}
                                                disabled={isCreating || includeGroups.length === 0}
                                            >
                                                {isCreating ? <RefreshCcw className="animate-spin" size={24} /> : (
                                                    <>
                                                        <span>Fetch Discography</span>
                                                        <ArrowRight size={20} />
                                                    </>
                                                )}
                                            </button>
                                        </div>
                                    )}
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </div>
                )}

                {step === 'confirm_albums' && (
                    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-8">
                        <div className="flex items-center justify-between">
                            <h3 className="text-xl font-black tracking-tighter uppercase italic">3. Confirm Selection</h3>
                            <div className="flex gap-2">
                                <button className="px-4 py-1.5 rounded-lg bg-white/5 border border-white/10 text-[10px] font-black uppercase tracking-widest italic hover:bg-white/10" onClick={() => setSelectedAlbumIds(new Set(allAlbums.map(a => a.id)))}>Select All</button>
                                <button className="px-4 py-1.5 rounded-lg bg-white/5 border border-white/10 text-[10px] font-black uppercase tracking-widest italic hover:bg-white/10" onClick={() => setSelectedAlbumIds(new Set())}>Deselect All</button>
                            </div>
                        </div>
                        
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 max-h-[400px] overflow-y-auto pr-2 no-scrollbar">
                            {allAlbums.length === 0 ? (
                                <p className="col-span-full py-20 text-center text-[#a1a1aa] font-black uppercase tracking-widest italic text-sm">No albums found.</p>
                            ) : (
                                allAlbums.map(album => (
                                    <div 
                                        key={album.id} 
                                        className={`relative aspect-square rounded-2xl overflow-hidden cursor-pointer border-4 transition-all duration-300 ${selectedAlbumIds.has(album.id) ? 'border-[#1db954] shadow-2xl scale-95' : 'border-transparent hover:border-white/20'}`}
                                        onClick={() => toggleAlbum(album.id)}
                                    >
                                        {album.images.length > 0 ? (
                                            <img src={album.images[0].url} alt={album.name} className={`w-full h-full object-cover transition-opacity ${selectedAlbumIds.has(album.id) ? 'opacity-40' : 'opacity-100'}`} />
                                        ) : (
                                            <div className="w-full h-full bg-white/5" />
                                        )}
                                        <div className="absolute inset-x-0 bottom-0 p-3 bg-linear-to-t from-black/80 to-transparent">
                                            <p className="text-[10px] font-black text-white uppercase tracking-tighter line-clamp-2 leading-none italic">{album.name}</p>
                                        </div>
                                        {selectedAlbumIds.has(album.id) && (
                                            <div className="absolute inset-0 flex items-center justify-center">
                                                <div className="w-12 h-12 rounded-full bg-[#1db954] text-black flex items-center justify-center shadow-2xl">
                                                    <Check size={28} strokeWidth={4} />
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                ))
                            )}
                        </div>

                        <div className="flex gap-4">
                            <button className="flex-1 h-16 rounded-2xl bg-white/5 border border-white/10 text-xs font-black uppercase tracking-widest italic hover:bg-white/10 transition-all" onClick={() => setStep('search')}>Go Back</button>
                            <button 
                                className="flex-[2] btn-primary h-16 text-sm" 
                                onClick={handleCreatePlaylist}
                                disabled={selectedAlbumIds.size === 0}
                            >
                                Generate ({selectedAlbumIds.size}) Tracks
                            </button>
                        </div>
                    </motion.div>
                )}

                {(step === 'creating' || isCreating) && step !== 'confirm_albums' && (
                    <div className="flex flex-col items-center justify-center py-24 gap-6">
                        <RefreshCcw className="animate-spin text-[#1db954]" size={48} strokeWidth={3} />
                        <div className="flex flex-col items-center gap-2">
                            <p className="font-black text-white uppercase tracking-[0.3em] italic text-lg">{statusMsg}</p>
                            <p className="text-[10px] font-bold text-[#a1a1aa] uppercase tracking-widest italic opacity-50">This might take a moment...</p>
                        </div>
                    </div>
                )}

                {step === 'success' && playlistUrl && (
                    <motion.div 
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        className="flex flex-col items-center justify-center py-12 gap-8 text-center"
                    >
                        <div className="w-24 h-24 rounded-full bg-[#1db954] text-black flex items-center justify-center shadow-[0_0_50px_rgba(29,185,84,0.4)]">
                            <Check size={48} strokeWidth={4} />
                        </div>
                        <div className="flex flex-col gap-2">
                            <h3 className="text-4xl font-black text-[#1db954] tracking-tighter uppercase italic">Mission Accomplished</h3>
                            <p className="text-[#a1a1aa] font-black uppercase tracking-[0.2em] italic text-xs">Discography generated and uploaded to Spotify</p>
                        </div>
                        <div className="flex flex-col w-full gap-4">
                            <a href={playlistUrl} target="_blank" rel="noreferrer" className="btn-primary w-full h-16 flex items-center justify-center gap-2 no-underline text-black">
                                <span>Beautify your Library</span>
                                <ExternalLink size={20} />
                            </a>
                            <button className="w-full h-16 rounded-2xl bg-white/5 border border-white/10 text-xs font-black uppercase tracking-widest italic hover:bg-white/10 transition-all" onClick={handleReset}>
                                Create Another Discography
                            </button>
                        </div>
                    </motion.div>
                )}
            </div>
        </div>
    );
}
