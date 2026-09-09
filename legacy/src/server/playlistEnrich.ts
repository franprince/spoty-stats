import { fetchWithRetry, SPOTIFY_API } from './index';

interface SpotifyImage {
    url: string;
    height: number;
    width: number;
}

interface SpotifyArtist {
    id: string;
    name: string;
    href: string;
    uri: string;
}

interface SpotifyAlbum {
    id: string;
    name: string;
    images: SpotifyImage[];
    release_date: string;
    album_type: string;
}

interface SpotifyTrack {
    id: string;
    name: string;
    uri: string;
    duration_ms: number;
    popularity: number;
    track_number: number;
    disc_number: number;
    explicit: boolean;
    is_local: boolean;
    album: SpotifyAlbum;
    artists: SpotifyArtist[];
}

interface PlaylistEnrichResult {
    tracks: any[];
    albums: any[];
    artistIds: string[];
    failedUris: string[];
    error?: string;
}

/**
 * Enriches tracks using a temporary private playlist as a vehicle to fetch full objects in one batch call.
 * 4-step lifecycle: Create -> Populate -> Extract -> Delete.
 */
export async function enrichTracksViaPlaylist(trackUris: string[], token: string): Promise<PlaylistEnrichResult> {
    // Ensure we have full Spotify URIs for all tracks
    const formattedUris = trackUris.map(uri => {
        if (uri && uri.startsWith('spotify:track:')) return uri;
        // If it looks like just an ID (22 chars), prepend the prefix
        if (uri && uri.length === 22) return `spotify:track:${uri}`;
        return uri;
    }).filter(Boolean) as string[];

    if (formattedUris.length === 0) {
        return { tracks: [], albums: [], artistIds: [], failedUris: [] };
    }

    let playlistId: string | null = null;
    const result: PlaylistEnrichResult = {
        tracks: [],
        albums: [],
        artistIds: [],
        failedUris: []
    };

    try {
        // 1. Create a temporary private playlist
        const createRes = await fetchWithRetry(`${SPOTIFY_API}/me/playlists`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                name: `_spoty-enrich-tmp-${Date.now()}`,
                description: 'Temporary playlist for metadata enrichment. Should be auto-deleted.',
                public: false
            })
        });

        if (!createRes.ok) {
            const errorBody = await createRes.text();
            const message = `Playlist creation failed [${createRes.status}]: ${errorBody}. Cancelling enrichment.`;
            throw new Error(message);
        }
        const playlist = await createRes.json();
        playlistId = playlist.id;
        if (!playlistId) {
            throw new Error("Playlist created but no ID received. Cancelling enrichment.");
        }

        // Wait 3 seconds to ensure playlist creation is propagated
        await new Promise(r => setTimeout(r, 3000));

        // 2. Populate the playlist
        // Spotify limits to 100 tracks per request, we are doing batches of 50.
        const populateRes = await fetchWithRetry(`${SPOTIFY_API}/playlists/${playlistId}/items`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ uris: formattedUris })
        });

        if (!populateRes.ok) {
            const errorBody = await populateRes.text();
            throw new Error(`Step 2 (Populate Playlist) failed [${populateRes.status}]: ${errorBody}`);
        }

        // Wait 3 seconds to ensure tracks are available for extraction
        await new Promise(r => setTimeout(r, 3000));

        // 3. Extract full track objects
        const extractRes = await fetchWithRetry(`${SPOTIFY_API}/playlists/${playlistId}/items?limit=50`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });

        if (!extractRes.ok) {
            const errorBody = await extractRes.text();
            throw new Error(`Step 3 (Extract Tracks) failed [${extractRes.status}]: ${errorBody}`);
        }
        const data = await extractRes.json();

        // Map and flatten response
        const artistsSet = new Set<string>();

        for (const item of data.items || []) {
            const track = item.track as SpotifyTrack;
            if (!track || track.is_local) continue;

            result.tracks.push({
                id: track.id,
                name: track.name,
                uri: track.uri,
                popularity: track.popularity,
                duration_ms: track.duration_ms,
                track_number: track.track_number,
                disc_number: track.disc_number,
                explicit: track.explicit ? 1 : 0,
                release_date: track.album.release_date,
                album_id: track.album.id,
                album_name: track.album.name,
                album_image: track.album.images?.[0]?.url || null,
                artist_names: track.artists.map(a => a.name).join(', '),
                artist_ids: track.artists.map(a => a.id).join(', '),
                raw_json: JSON.stringify(track)
            });

            if (track.album) {
                result.albums.push({
                    id: track.album.id,
                    name: track.album.name,
                    image: track.album.images?.[0]?.url || null,
                    raw_json: JSON.stringify(track.album)
                });
            }

            for (const artist of track.artists || []) {
                artistsSet.add(artist.id);
            }
        }

        result.artistIds = Array.from(artistsSet);

    } catch (error: any) {
        console.error(`[PLAYLIST-ENRICH] Error:`, error);
        result.failedUris = trackUris;
        result.error = error.message || String(error);
    } finally {
        // 4. Cleanup: Unfollow/Delete the temporary playlist
        if (playlistId) {
            try {
                const deleteRes = await fetchWithRetry(`${SPOTIFY_API}/playlists/${playlistId}/followers`, {
                    method: 'DELETE',
                    headers: { 'Authorization': `Bearer ${token}` }
                });
                if (deleteRes.ok) {
                    console.log(`[PLAYLIST-ENRICH] Successfully deleted temp playlist ${playlistId}`);
                } else {
                    console.warn(`[PLAYLIST-ENRICH] Failed to delete temp playlist ${playlistId}: ${deleteRes.status}`);
                }
            } catch (e) {
                console.error(`[PLAYLIST-ENRICH] Error during cleanup:`, e);
            }
        }
    }

    return result;
}
