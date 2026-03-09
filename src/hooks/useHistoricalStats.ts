import { useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

export const useHistoricalStats = (token?: string) => {
    const queryClient = useQueryClient();

    const statsQuery = useQuery({
        queryKey: ['historical-stats', token],
        queryFn: async () => {
            const res = await fetch('/api/stats', {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('Failed to fetch stats');
            return res.json();
        },
        refetchInterval: 30000,
        enabled: !!token,
    });

    const syncMutation = useMutation({
        mutationFn: async (authToken: string) => {
            const res = await fetch('/api/sync', {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${authToken}`
                },
                body: JSON.stringify({ token: authToken })
            });
            if (!res.ok) throw new Error('Sync failed');
            return res.json();
        },
        onSuccess: () => {
            // Invalidate stats and history to trigger a refresh after sync
            queryClient.invalidateQueries({ queryKey: ['historical-stats'] });
            queryClient.invalidateQueries({ queryKey: ['historical-history'] });
        }
    });

    // Trigger sync once per token change, but not on every render
    useEffect(() => {
        if (token) {
            syncMutation.mutate(token);
        }
    }, [token]);

    return {
        stats: statsQuery.data || null,
        loading: statsQuery.isLoading || syncMutation.isPending
    };
};

export const useArtistLocalStats = (token: string, artistName: string | null) => {
    return useQuery({
        queryKey: ['artist-local-stats', artistName],
        queryFn: async () => {
            const result = await fetch(`/api/artist-stats?name=${encodeURIComponent(artistName!)}`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!result.ok) throw new Error('Failed to fetch local artist stats');
            return result.json();
        },
        enabled: !!token && !!artistName,
    });
};

export const useEveryNoiseGenres = (token: string, artistId: string | null, artistName: string | null) => {
    return useQuery({
        queryKey: ['everynoise-genres', artistId, artistName],
        queryFn: async () => {
            const result = await fetch(`/api/everynoise-genres?id=${artistId}&name=${encodeURIComponent(artistName!)}`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!result.ok) throw new Error('Failed to fetch Everynoise genres');
            return result.json();
        },
        enabled: !!token && !!artistId && !!artistName,
        staleTime: Infinity, // Genres rarely change, don't refetch on focus
    });
};

export const useHistoricalHistory = (token: string, limit: number = 100, from?: string, to?: string) => {
    return useQuery({
        queryKey: ['historical-history', limit, from, to],
        queryFn: async () => {
            const params = new URLSearchParams({ limit: limit.toString() });
            if (from) params.append('from', from);
            if (to) params.append('to', to);
            const result = await fetch(`/api/history?${params.toString()}`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!result.ok) throw new Error('Failed to fetch historical history');
            return result.json();
        },
        enabled: !!token,
    });
};
