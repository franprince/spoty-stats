import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { SpotifyToolsClient, type SpotifyArtist, type SpotifyTrack, type SpotifyAlbum } from '../../lib/spotify-tools';
import './DiscographyMaker.css';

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
        } catch (err: any) {
            setErrorMsg(err.message || 'Error searching artist.');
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
        } catch (err: any) {
            setErrorMsg(err.message || 'Error fetching albums.');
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
        } catch (err: any) {
            console.error('Error:', err);
            setErrorMsg(err.message || 'Error updating playlist.');
            setStep('confirm_albums');
        } finally {
            setIsCreating(false);
        }
    };

    return (
        <div className="spoty-lists-tool">
            <div className="glass-container">
                <div style={{ textAlign: 'left', marginBottom: '20px' }}>
                    <h1 className="title">Discography Maker</h1>
                    <p className="subtitle">Search for an artist to generate their full playlist.</p>
                </div>

                {step === 'search' && (
                    <>
                        <form onSubmit={handleSearch} style={{ marginBottom: '20px' }}>
                            <input 
                                type="text" 
                                className="input-field" 
                                placeholder="Artist name (e.g., Wagamama)" 
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                            />
                            <button type="submit" className="btn" style={{ width: '100%' }} disabled={isSearching || isCreating}>
                                {isSearching ? <div className="loader"></div> : 'Search'}
                            </button>
                        </form>

                        {errorMsg && <p className="error-text">{errorMsg}</p>}

                        <AnimatePresence>
                            {searchResults.length > 0 && !isCreating && !playlistUrl && (
                                <motion.div 
                                    initial={{ opacity: 0, height: 0 }}
                                    animate={{ opacity: 1, height: 'auto' }}
                                    exit={{ opacity: 0, height: 0 }}
                                    style={{ marginTop: '20px' }}
                                >
                                    <div style={{ maxHeight: '300px', overflowY: 'auto', paddingRight: '10px' }}>
                                        {searchResults.map(artist => (
                                            <div 
                                                key={artist.id} 
                                                className={`artist-result ${selectedArtist?.id === artist.id ? 'selected' : ''}`}
                                                onClick={() => setSelectedArtist(artist)}
                                            >
                                                {artist.images.length > 0 ? (
                                                    <img src={artist.images[0].url} alt={artist.name} className="artist-image" />
                                                ) : (
                                                    <div className="artist-image" style={{ background: '#333' }}></div>
                                                )}
                                                <div className="artist-info">
                                                    <p className="artist-name">{artist.name}</p>
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    {selectedArtist && (
                                        <div style={{ marginTop: '25px', padding: '15px', background: 'rgba(255,255,255,0.03)', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.05)' }}>
                                            <p className="subtitle" style={{ marginBottom: '15px', color: 'white', fontSize: '0.9rem', fontWeight: 'bold' }}>Step 1: Select Album Types</p>
                                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '20px' }}>
                                                {['album', 'single', 'compilation', 'appears_on'].map(group => (
                                                    <label key={group} style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', fontSize: '0.8rem', opacity: includeGroups.includes(group) ? 1 : 0.5 }}>
                                                        <input 
                                                            type="checkbox" 
                                                            checked={includeGroups.includes(group)} 
                                                            onChange={() => toggleGroup(group)} 
                                                            style={{ accentColor: 'var(--primary)' }}
                                                        />
                                                        {group.replace('_', ' ').charAt(0).toUpperCase() + group.replace('_', ' ').slice(1)}
                                                    </label>
                                                ))}
                                            </div>

                                            <p className="subtitle" style={{ marginBottom: '10px', color: 'white', fontSize: '0.9rem', fontWeight: 'bold' }}>Step 2: Destination</p>
                                            <select 
                                                className="input-field" 
                                                value={selectedPlaylistId} 
                                                onChange={(e) => setSelectedPlaylistId(e.target.value)}
                                                style={{ width: '100%', marginBottom: '20px' }}
                                            >
                                                <option value="new">Create New Playlist</option>
                                                {savedPlaylists.map(p => (
                                                    <option key={p.id} value={p.id}>{p.name}</option>
                                                ))}
                                            </select>

                                            <button 
                                                className="btn" 
                                                style={{ width: '100%' }}
                                                onClick={handleFetchAlbums}
                                                disabled={isCreating || includeGroups.length === 0}
                                            >
                                                {isCreating ? <div className="loader"></div> : 'Fetch Albums'}
                                            </button>
                                        </div>
                                    )}
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </>
                )}

                {step === 'confirm_albums' && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
                            <p className="subtitle" style={{ color: 'white', fontWeight: 'bold' }}>Step 3: Confirm Albums</p>
                            <div style={{ display: 'flex', gap: '8px' }}>
                                <button className="btn-text" onClick={() => setSelectedAlbumIds(new Set(allAlbums.map(a => a.id)))}>All</button>
                                <button className="btn-text" onClick={() => setSelectedAlbumIds(new Set())}>None</button>
                            </div>
                        </div>
                        
                        <div className="albums-grid">
                            {allAlbums.length === 0 ? (
                                <p className="subtitle" style={{ textAlign: 'center', padding: '20px', gridColumn: '1/ -1' }}>No albums found with selected filters.</p>
                            ) : (
                                allAlbums.map(album => (
                                    <div 
                                        key={album.id} 
                                        className={`album-card ${selectedAlbumIds.has(album.id) ? 'selected' : ''}`}
                                        onClick={() => toggleAlbum(album.id)}
                                    >
                                        {album.images.length > 0 ? (
                                            <img src={album.images[0].url} alt={album.name} />
                                        ) : (
                                            <div style={{ width: '100%', height: '100%', background: '#333' }}></div>
                                        )}
                                        <div className="album-overlay">
                                            <p className="album-title">{album.name}</p>
                                        </div>
                                        <div className="album-check">✓</div>
                                    </div>
                                ))
                            )}
                        </div>

                        <div style={{ display: 'flex', gap: '10px' }}>
                            <button className="btn" style={{ flex: 1, background: 'rgba(255,255,255,0.05)', color: 'white' }} onClick={() => setStep('search')}>Back</button>
                            <button 
                                className="btn" 
                                style={{ flex: 2 }} 
                                onClick={handleCreatePlaylist}
                                disabled={selectedAlbumIds.size === 0}
                            >
                                Generate Playlist ({selectedAlbumIds.size})
                            </button>
                        </div>
                    </motion.div>
                )}

                {(step === 'creating' || isCreating) && step !== 'confirm_albums' && (
                    <div className="status-message">
                        <div className="loader" style={{ margin: '0 auto 10px auto', display: 'block' }}></div>
                        {statusMsg}
                    </div>
                )}

                {step === 'success' && playlistUrl && (
                    <div className="status-message" style={{ background: 'rgba(29, 185, 84, 0.1)', border: '1px solid var(--primary)' }}>
                        <h3 style={{ color: 'var(--primary)', marginBottom: '10px' }}>Success!</h3>
                        <p>Playlist updated with selected discography.</p>
                        <div style={{ display: 'flex', gap: '10px', marginTop: '15px' }}>
                            <a href={playlistUrl} target="_blank" rel="noreferrer" className="btn" style={{ flex: 1, textDecoration: 'none', color: '#000', textAlign: 'center' }}>
                                Open Spotify
                            </a>
                            <button className="btn" onClick={handleReset} style={{ flex: 1, background: 'rgba(255,255,255,0.1)', color: 'white', border: '1px solid rgba(255,255,255,0.2)' }}>
                                Add Another
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
