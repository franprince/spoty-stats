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

export const useArtistData = (token: string | null, artistId: string | null) => {
    return useQuery({
        queryKey: ['artist-data', token, artistId],
        queryFn: async () => {
            const res = await fetch(`${API_BASE}/artist-stats?id=${artistId}`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('Failed to fetch artist data');
            const data = await res.json();
            
            // Map artist info to Spotify structure for compatibility
            const artist = data.artist || {};
            const rawGenres = artist.genres;
            let genres = [];
            if (Array.isArray(rawGenres)) {
                genres = rawGenres;
            } else if (typeof rawGenres === 'string') {
                try { genres = JSON.parse(rawGenres); } catch (e) { genres = []; }
            }

            const followers = typeof artist.followers === 'object' && artist.followers !== null
                ? artist.followers.total
                : (artist.followers || 0);

            const images = artist.images && artist.images.length > 0
                ? artist.images
                : (artist.image ? [{ url: artist.image }] : []);

            return {
                ...data,
                artist: {
                    ...artist,
                    images,
                    followers: { total: followers },
                    genres
                }
            };
        },
        staleTime: 300000, // 5 minutes
        enabled: !!token && !!artistId,
    });
};

export const useArtistTopTracks = (token: string | null, artistId: string | null) => {
    const { data } = useArtistData(token, artistId);
    return { data: { tracks: data?.top_tracks || [] }, isLoading: false };
};

export const useArtist = (token: string | null, artistId: string | null) => {
    const { data, isLoading } = useArtistData(token, artistId);
    return { data: data?.artist, isLoading };
};

export const useArtistAlbums = (token: string | null, artistId: string | null) => {
    const { data } = useArtistData(token, artistId);
    return { data: { items: data?.albums || [] }, isLoading: false };
};
