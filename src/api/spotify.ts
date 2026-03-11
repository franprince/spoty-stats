/**
 * Spotify API Client
 */

const BASE_URL = 'https://api.spotify.com/v1';

export const fetchProfile = async (token: string) => {
    const result = await fetch(`${BASE_URL}/me`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
    });
    if (!result.ok) throw new Error(`Failed to fetch profile: ${result.status}`);
    return result.json();
};

export const fetchTopItems = async (token: string, type: 'tracks' | 'artists', timeRange: 'long_term' | 'medium_term' | 'short_term' = 'long_term', limit: number = 20) => {
    const params = new URLSearchParams({
        time_range: timeRange,
        limit: limit.toString(),
    });

    const result = await fetch(`${BASE_URL}/me/top/${type}?${params.toString()}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
    });

    if (!result.ok) throw new Error(`Failed to fetch top ${type}`);
    const data = await result.json();
    return data;
};

export const fetchRecentlyPlayed = async (token: string, limit: number = 50) => {
    const params = new URLSearchParams({ limit: limit.toString() });

    const result = await fetch(`${BASE_URL}/me/player/recently-played?${params.toString()}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
    });

    if (!result.ok) throw new Error(`Failed to fetch recently played: ${result.status}`);
    return result.json();
};

export const fetchArtistTopTracks = async (token: string, artistName: string, market: string) => {
    const params = new URLSearchParams({
        q: `artist:"${artistName}"`,
        type: 'track',
        market,
        limit: '10'
    });
    const result = await fetch(`${BASE_URL}/search?${params.toString()}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
    });
    if (!result.ok) throw new Error(`Failed to fetch artist top tracks: ${result.status}`);
    const data = await result.json();
    return data.tracks; // Returns { items: Track[] }
};

export const fetchArtist = async (token: string, artistId: string) => {
    const result = await fetch(`${BASE_URL}/artists/${artistId}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
    });
    if (!result.ok) throw new Error(`Failed to fetch artist profile: ${result.status}`);
    return result.json();
};

export const fetchArtists = async (token: string, artistIds: string[]) => {
    if (artistIds.length === 0) return { artists: [] };
    const params = new URLSearchParams({ ids: artistIds.join(',') });
    const result = await fetch(`${BASE_URL}/artists?${params.toString()}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
    });
    if (!result.ok) throw new Error(`Failed to fetch bulk artists: ${result.status}`);
    return result.json();
};

export const fetchArtistAlbums = async (token: string, artistId: string, limit: number = 10) => {
    const params = new URLSearchParams({ include_groups: 'album,single', limit: limit.toString() });
    const result = await fetch(`${BASE_URL}/artists/${artistId}/albums?${params.toString()}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
    });
    if (!result.ok) throw new Error(`Failed to fetch artist albums: ${result.status}`);
    return result.json();
};
