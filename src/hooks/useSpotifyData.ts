import { useQuery, useQueries } from '@tanstack/react-query';
import { fetchProfile, fetchTopItems, fetchRecentlyPlayed, fetchArtistTopTracks, fetchArtistAlbums, fetchArtist } from '../api/spotify';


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
        queryFn: () => fetchTopItems(token!, 'tracks', timeRange),
        staleTime: 300000, // 5 minutes
        enabled: !!token,
    });
};

export const useTopArtists = (token: string | null, timeRange: 'long_term' | 'medium_term' | 'short_term' = 'long_term') => {
    return useQuery({
        queryKey: ['top-artists', token, timeRange],
        queryFn: () => fetchTopItems(token!, 'artists', timeRange),
        staleTime: 300000, // 5 minutes
        enabled: !!token,
    });
};

export const useArtistHistory = (token: string | null, artistId: string | null) => {
    const timeRanges: ('short_term' | 'medium_term' | 'long_term')[] = ['short_term', 'medium_term', 'long_term'];

    const results = useQueries({
        queries: timeRanges.map((range) => ({
            queryKey: ['top-artists', token, range],
            queryFn: () => fetchTopItems(token!, 'artists', range),
            staleTime: 300000, // 5 minutes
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
        queryFn: () => fetchRecentlyPlayed(token!),
        enabled: !!token,
    });
};

export const useArtistTopTracks = (token: string | null, artistId: string | null, market: string | undefined) => {
    return useQuery({
        queryKey: ['artist-top-tracks', token, artistId, market],
        queryFn: () => fetchArtistTopTracks(token!, artistId!, market || 'US'),
        enabled: !!token && !!artistId,
    });
};

export const useArtist = (token: string | null, artistId: string | null) => {
    // Basic validation: Spotify IDs are base62 [a-zA-Z0-9].
    // If it contains non-alphanumeric chars or starts with 'local:', it's not for Spotify API.
    const isValidId = Boolean(artistId && /^[a-zA-Z0-9]+$/.test(artistId));

    return useQuery({
        queryKey: ['artist', token, artistId],
        queryFn: () => fetchArtist(token!, artistId!),
        enabled: !!token && !!artistId && isValidId,
    });
};

export const useArtistAlbums = (token: string | null, artistId: string | null) => {
    const isValidId = Boolean(artistId && /^[a-zA-Z0-9]+$/.test(artistId));

    return useQuery({
        queryKey: ['artist-albums', token, artistId],
        queryFn: () => fetchArtistAlbums(token!, artistId!),
        enabled: !!token && !!artistId && isValidId,
    });
};
