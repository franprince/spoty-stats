import { useQuery, useQueries } from '@tanstack/react-query';
import { fetchProfile } from '../api/spotify';

const API_BASE = '/api';

export const useProfile = (token: string | null) => {
    return useQuery({
        queryKey: ['profile', token],
        queryFn: () => fetchProfile(token!),
        staleTime: 900000, // 15 minutes
        enabled: !!token,
    });
};

export const useTopTracks = (token: string | null, timeRange: 'long_term' | 'medium_term' | 'short_term' = 'long_term') => {
    return useQuery({
        queryKey: ['top-tracks', token, timeRange],
        queryFn: async () => {
            const res = await fetch(`${API_BASE}/stats/top-items?type=tracks&time_range=${timeRange}`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('Failed to fetch local top tracks');
            return res.json();
        },
        staleTime: 300000, // 5 minutes
        enabled: !!token,
    });
};

export const useTopArtists = (token: string | null, timeRange: 'long_term' | 'medium_term' | 'short_term' = 'long_term') => {
    return useQuery({
        queryKey: ['top-artists', token, timeRange],
        queryFn: async () => {
            const res = await fetch(`${API_BASE}/stats/top-items?type=artists&time_range=${timeRange}`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('Failed to fetch local top artists');
            return res.json();
        },
        staleTime: 300000, // 5 minutes
        enabled: !!token,
    });
};

// Artist history still uses top artists from Spotify technically in its original logic, 
// but we'll adapt it to use our local top items.
export const useArtistHistory = (token: string | null, artistId: string | null) => {
    const timeRanges: ('short_term' | 'medium_term' | 'long_term')[] = ['short_term', 'medium_term', 'long_term'];

    const results = useQueries({
        queries: timeRanges.map((range) => ({
            queryKey: ['top-artists', token, range],
            queryFn: async () => {
                const res = await fetch(`${API_BASE}/stats/top-items?type=artists&time_range=${range}`, {
                    headers: { 'Authorization': `Bearer ${token}` }
                });
                return res.json();
            },
            staleTime: 300000,
            enabled: !!token && !!artistId,
        })),
    });

    const history = timeRanges.map((range, index) => {
        const data = results[index].data;
        const artistMatch = data?.items?.find((a: any) => a.id === artistId);

        return {
            range: range === 'short_term' ? '4 Weeks' : range === 'medium_term' ? '6 Months' : 'Lifetime',
            rank: artistMatch ? data.items.indexOf(artistMatch) + 1 : 100,
            popularity: artistMatch?.popularity || 0
        };
    }).reverse();

    return { history, isLoading: results.some(r => r.isLoading), isError: results.some(r => r.isError) };
};

export const useRecentlyPlayed = (token: string | null) => {
    return useQuery({
        queryKey: ['recently-played', token],
        queryFn: async () => {
            const res = await fetch(`${API_BASE}/history?limit=50`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('Failed to fetch local history');
            return res.json();
        },
        enabled: !!token,
    });
};

export const useArtistTopTracks = (token: string | null, artistId: string | null, market: string | undefined) => {
    // We already have top tracks in /api/artist-stats, but if specifically requested via hook:
    return useQuery({
        queryKey: ['artist-top-tracks', token, artistId, market],
        queryFn: async () => {
            const res = await fetch(`${API_BASE}/artist-stats?id=${artistId}`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('Failed to fetch local artist tracks');
            const data = await res.json();
            return { tracks: data.top_tracks }; // Wrap in tracks key for compatibility
        },
        enabled: !!token && !!artistId,
    });
};

export const useArtist = (token: string | null, artistId: string | null) => {
    return useQuery({
        queryKey: ['artist', token, artistId],
        queryFn: async () => {
            const res = await fetch(`${API_BASE}/artist-stats?id=${artistId}`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('Failed to fetch local artist');
            const data = await res.json();
            // Map artist info to Spotify structure
            const artist = data.artist || {};
            return {
                ...artist,
                images: artist.image ? [{ url: artist.image }] : [],
                followers: { total: artist.followers || 0 },
                genres: artist.genres ? JSON.parse(artist.genres) : []
            };
        },
        enabled: !!token && !!artistId,
    });
};

export const useArtistAlbums = (token: string | null, artistId: string | null) => {
    return useQuery({
        queryKey: ['artist-albums', token, artistId],
        queryFn: async () => {
             const res = await fetch(`${API_BASE}/artist-stats?id=${artistId}`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('Failed to fetch local artist albums');
            const data = await res.json();
            return { items: data.albums || [] };
        },
        enabled: !!token && !!artistId,
    });
};
