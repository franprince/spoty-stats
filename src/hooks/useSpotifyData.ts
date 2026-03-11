import { useQuery, useQueries } from '@tanstack/react-query';
import { fetchProfile, fetchTopItems, fetchRecentlyPlayed, fetchArtistTopTracks, fetchArtistAlbums, fetchArtist, fetchArtists } from '../api/spotify';

export const useProfile = (token: string | null) => {
    return useQuery({
        queryKey: ['profile', token],
        queryFn: () => fetchProfile(token!),
        enabled: !!token,
    });
};

export const useTopTracks = (token: string | null, timeRange: 'long_term' | 'medium_term' | 'short_term' = 'long_term') => {
    return useQuery({
        queryKey: ['top-tracks', token, timeRange],
        queryFn: () => fetchTopItems(token!, 'tracks', timeRange),
        enabled: !!token,
    });
};

export const useTopArtists = (token: string | null, timeRange: 'long_term' | 'medium_term' | 'short_term' = 'long_term') => {
    return useQuery({
        queryKey: ['top-artists', token, timeRange],
        queryFn: async () => {
            const topArtists = await fetchTopItems(token!, 'artists', timeRange);
            const artistIds = topArtists.items.map((a: any) => a.id);
            
            if (artistIds.length > 0) {
                try {
                    const fullArtists = await fetchArtists(token!, artistIds);
                    const artistMap = new Map((fullArtists.artists as any[]).map((a: any) => [a.id, a]));
                    
                    topArtists.items = topArtists.items.map((item: any) => {
                        const fullData = artistMap.get(item.id);
                        if (fullData) {
                            return {
                                ...item,
                                followers: fullData.followers,
                                images: fullData.images, 
                                popularity: fullData.popularity
                            };
                        }
                        return item;
                    });
                } catch (e) {
                    console.error('Failed to augment top artists with full data', e);
                }
            }
            
            return topArtists;
        },
        enabled: !!token,
    });
};

export const useArtistHistory = (token: string | null, artistId: string | null) => {
    const timeRanges: ('short_term' | 'medium_term' | 'long_term')[] = ['short_term', 'medium_term', 'long_term'];

    const results = useQueries({
        queries: timeRanges.map((range) => ({
            queryKey: ['top-artists', token, range],
            queryFn: () => fetchTopItems(token!, 'artists', range),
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

export const useArtistTopTracks = (token: string | null, artistName: string | null, market: string | undefined) => {
    return useQuery({
        queryKey: ['artist-top-tracks', token, artistName, market],
        queryFn: () => fetchArtistTopTracks(token!, artistName!, market || 'US'),
        enabled: !!token && !!artistName,
    });
};

export const useArtist = (token: string | null, artistId: string | null) => {
    return useQuery({
        queryKey: ['artist', token, artistId],
        queryFn: () => fetchArtist(token!, artistId!),
        enabled: !!token && !!artistId,
    });
};

export const useArtistAlbums = (token: string | null, artistId: string | null) => {
    return useQuery({
        queryKey: ['artist-albums', token, artistId],
        queryFn: () => fetchArtistAlbums(token!, artistId!),
        enabled: !!token && !!artistId,
    });
};
