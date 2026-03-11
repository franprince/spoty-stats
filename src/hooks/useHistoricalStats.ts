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

const getTimezoneOffset = (tzName: string) => {
    try {
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone: tzName,
            timeZoneName: 'longOffset'
        }).formatToParts(new Date());
        
        const offsetPart = parts.find(p => p.type === 'timeZoneName')?.value;
        if (!offsetPart) return '+0';
        
        // offsetPart is like "GMT-03:00" or "GMT+05:30"
        const match = offsetPart.match(/[+-]\d+/);
        return match ? match[0] : '+0';
    } catch (e) {
        return '+0';
    }
};

export const useActivityStats = (token: string) => {
    const { settings } = useSettings(token);
    const tzOffset = getTimezoneOffset(settings.timezone || 'UTC');

    return useQuery({
        queryKey: ['activity-hourly', token, tzOffset],
        queryFn: async () => {
            const result = await fetch(`/api/activity-hourly?tz=${encodeURIComponent(tzOffset)}`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!result.ok) throw new Error('Failed to fetch activity stats');
            return result.json();
        },
        enabled: !!token,
    });
};

export const useStopStats = (token: string) => {
    const { settings } = useSettings(token);
    const tzOffset = getTimezoneOffset(settings.timezone || 'UTC');

    return useQuery({
        queryKey: ['activity-stops', token, tzOffset],
        queryFn: async () => {
            const result = await fetch(`/api/activity-stops?tz=${encodeURIComponent(tzOffset)}`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!result.ok) throw new Error('Failed to fetch stop stats');
            return result.json();
        },
        enabled: !!token,
    });
};
export const useDailyTimeline = (token: string, date: string) => {
    const { settings } = useSettings(token);
    const tzOffset = getTimezoneOffset(settings.timezone || 'UTC');

    return useQuery({
        queryKey: ['daily-timeline', token, date, tzOffset],
        queryFn: async () => {
            const result = await fetch(`/api/daily-timeline?date=${date}&tz=${encodeURIComponent(tzOffset)}`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!result.ok) throw new Error('Failed to fetch daily timeline');
            return result.json();
        },
        enabled: !!token && !!date,
    });
};

export const useSettings = (token: string) => {
    const queryClient = useQueryClient();

    const settingsQuery = useQuery({
        queryKey: ['user-settings'],
        queryFn: async () => {
            const res = await fetch('/api/settings', {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('Failed to fetch settings');
            return res.json();
        },
        enabled: !!token,
    });

    const updateSettingMutation = useMutation({
        mutationFn: async ({ key, value }: { key: string, value: any }) => {
            const res = await fetch('/api/settings', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({ key, value })
            });
            if (!res.ok) throw new Error('Failed to update setting');
            return res.json();
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['user-settings'] });
        }
    });

    return {
        settings: settingsQuery.data || {},
        isLoading: settingsQuery.isLoading,
        updateSetting: updateSettingMutation.mutate,
        isUpdating: updateSettingMutation.isPending
    };
};
