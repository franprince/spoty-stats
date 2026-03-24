import { useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';

export const useHistoricalStats = (token?: string) => {

    const statsQuery = useQuery({
        queryKey: ['historical-stats', token],
        queryFn: async () => {
            const res = await fetch('/api/stats', {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('Failed to fetch stats');
            return res.json();
        },
        staleTime: 60000, // 1 minute
        enabled: !!token,
    });

    return {
        stats: statsQuery.data || null,
        loading: statsQuery.isLoading
    };
};

export const useSync = (token: string | null) => {
    const queryClient = useQueryClient();
    const lastSyncToken = useRef<string | null>(null);

    const syncMutation = useMutation({
        mutationFn: async (authToken: string) => {
            const res = await fetch('/api/sync', {
                method: 'POST',
                headers: { 
                    'Authorization': `Bearer ${authToken}`
                }
            });
            if (!res.ok) throw new Error('Sync failed');
            return res.json();
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['historical-stats'] });
            queryClient.invalidateQueries({ queryKey: ['historical-history'] });
        }
    });

    useEffect(() => {
        if (token && token !== lastSyncToken.current) {
            syncMutation.mutate(token);
            lastSyncToken.current = token;
        }

        if (token) {
            const interval = setInterval(() => {
                console.log('[SYNC] Running scheduled client-side sync...');
                syncMutation.mutate(token);
            }, 2 * 60 * 60 * 1000);

            return () => clearInterval(interval);
        }
    }, [token, syncMutation]);

    return syncMutation;
};




export const useHistoricalHistory = (token: string, limit: number = 100, from?: string, to?: string) => {
    return useQuery({
        queryKey: ['historical-history', token, limit, from, to],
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
        staleTime: 30000, // 30 seconds
        enabled: !!token,
        placeholderData: keepPreviousData,
    });
};

const getTimezoneOffset = (tzName: string) => {
    try {
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone: tzName,
            timeZoneName: 'longOffset'
        }).formatToParts(new Date());
        
        const offsetPart = parts.find(p => p.type === 'timeZoneName')?.value;
        if (!offsetPart) return '+00:00';
        
        // offsetPart is like "GMT-03:00" or "GMT+05:30"
        const match = offsetPart.match(/[+-]\d+:\d+/);
        if (match) return match[0];
        
        const hourMatch = offsetPart.match(/[+-]\d+/);
        return hourMatch ? `${hourMatch[0]}:00` : '+00:00';
    } catch {
        return '+00:00';
    }
};

export const useActivityStats = (token: string) => {
    const { settings } = useSettings(token);
    const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const tzOffset = getTimezoneOffset(settings.timezone || localTz);

    return useQuery({
        queryKey: ['activity-hourly', token, tzOffset],
        queryFn: async () => {
            const result = await fetch(`/api/activity-hourly?tz=${encodeURIComponent(tzOffset)}`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!result.ok) throw new Error('Failed to fetch activity stats');
            return result.json();
        },
        staleTime: 60000, // 1 minute
        enabled: !!token,
    });
};

export const useStopStats = (token: string) => {
    const { settings } = useSettings(token);
    const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const tzOffset = getTimezoneOffset(settings.timezone || localTz);

    return useQuery({
        queryKey: ['activity-stops', token, tzOffset],
        queryFn: async () => {
            const result = await fetch(`/api/activity-stops?tz=${encodeURIComponent(tzOffset)}`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!result.ok) throw new Error('Failed to fetch stop stats');
            return result.json();
        },
        staleTime: 60000, // 1 minute
        enabled: !!token,
    });
};
export const useDailyTimeline = (token: string, date: string) => {
    const { settings } = useSettings(token);
    const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const tzOffset = getTimezoneOffset(settings.timezone || localTz);

    return useQuery({
        queryKey: ['daily-timeline', token, date, tzOffset],
        queryFn: async () => {
            const result = await fetch(`/api/daily-timeline?date=${date}&tz=${encodeURIComponent(tzOffset)}`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!result.ok) throw new Error('Failed to fetch daily timeline');
            return result.json();
        },
        staleTime: 30000, // 30 seconds
        enabled: !!token && !!date,
    });
};

export const useSettings = (token: string) => {
    const queryClient = useQueryClient();

    const settingsQuery = useQuery({
        queryKey: ['user-settings', token],
        queryFn: async () => {
            const res = await fetch('/api/settings', {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('Failed to fetch settings');
            return res.json();
        },
        staleTime: 300000, // 5 minutes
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

export const useResetDatabase = (token: string) => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: async () => {
            const res = await fetch('/api/reset', {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('Failed to reset database');
            return res.json();
        },
        onSuccess: () => {
            // Invalidate EVERYTHING
            queryClient.invalidateQueries();
            // Redirect or reload might be handled in the component
        }
    });
};

export const useTopTrackRace = (token: string, tzOffset: string) => {
    return useQuery({
        queryKey: ['top-track-race', token, tzOffset],
        queryFn: async () => {
            const res = await fetch(`/api/stats/top-track-race?tz=${encodeURIComponent(tzOffset)}`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('Failed to fetch top track race');
            return res.json();
        },
        staleTime: 600000, // 10 minutes
        enabled: !!token,
    });
};

export const useWeeklyTopTrack = (token: string, tzOffset: string) => {
    return useQuery({
        queryKey: ['weekly-top-track', token, tzOffset],
        queryFn: async () => {
            const res = await fetch(`/api/stats/weekly-top-track?tz=${encodeURIComponent(tzOffset)}`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('Failed to fetch weekly top track');
            return res.json();
        },
        staleTime: 600000, // 10 minutes
        enabled: !!token,
    });
};

export const useWeeklyPodium = (token: string, tzOffset: string) => {
    return useQuery({
        queryKey: ['weekly-podium', token, tzOffset],
        queryFn: async () => {
            const res = await fetch(`/api/stats/weekly-podium?tz=${encodeURIComponent(tzOffset)}`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('Failed to fetch weekly podium');
            return res.json();
        },
        staleTime: 600000, // 10 minutes
        enabled: !!token,
    });
};


export const useDashboardStats = (token: string, tzOffset: string) => {
    return useQuery({
        queryKey: ['dashboard-stats', token, tzOffset],
        queryFn: async () => {
            const res = await fetch(`/api/stats/dashboard?tz=${encodeURIComponent(tzOffset)}`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('Failed to fetch dashboard stats');
            return res.json();
        },
        staleTime: 600000, // 10 minutes
        enabled: !!token,
    });
};

export const useRefreshDashboardStats = (token: string, tzOffset: string) => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async () => {
            const res = await fetch(`/api/stats/refresh?tz=${encodeURIComponent(tzOffset)}`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('Failed to refresh dashboard stats');
            return res.json();
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
        }
    });
};

export const useScanEnrichment = (token: string) => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (lite: boolean = false) => {
            const res = await fetch('/api/enrich/scan', {
                method: 'POST',
                headers: { 
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ lite })
            });
            if (!res.ok) throw new Error('Failed to scan for missing metadata');
            return res.json();
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['pending-enrichment'] });
            queryClient.invalidateQueries({ queryKey: ['system-status'] });
        }
    });
};

export const useProcessDirectBatch = (token: string) => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (params: { type: 'artist' | 'album', ids: string[] }) => {
            const res = await fetch('/api/enrich/manual/process-batch', {
                method: 'POST',
                headers: { 
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(params)
            });
            if (!res.ok) throw new Error(`Failed to process ${params.type} batch`);
            return res.json();
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['pending-enrichment'] });
            queryClient.invalidateQueries({ queryKey: ['admin-status'] });
            queryClient.invalidateQueries({ queryKey: ['missing-artists'] });
        }
    });
};

export const useProcessIndividualArtists = (token: string) => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (ids: string[]) => {
            const res = await fetch('/api/enrich/manual/process-artist-individual', {
                method: 'POST',
                headers: { 
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ ids })
            });
            if (!res.ok) throw new Error(await res.text());
            return res.json();
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['pending-enrichment'] });
            queryClient.invalidateQueries({ queryKey: ['admin-status'] });
            queryClient.invalidateQueries({ queryKey: ['missing-artists'] });
            queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
        }
    });
};

export const useSystemStatus = (token: string) => {
    return useQuery({
        queryKey: ['system-status', token],
        queryFn: async () => {
            const res = await fetch('/api/admin/status', {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('Failed to fetch system status');
            return res.json();
        },
        refetchInterval: 5000, // Refresh every 5 seconds for "live" feel
        enabled: !!token,
    });
};

export const usePendingEnrichment = (token: string, type: 'track' | 'artist' | 'album' = 'track', includeFailed: boolean = false, lite: boolean = false) => {
    return useQuery({
        queryKey: ['pending-enrichment', token, type, includeFailed, lite],
        queryFn: async () => {
            const res = await fetch(`/api/enrich/pending?type=${type}&includeFailed=${includeFailed}&lite=${lite}`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('Failed to fetch pending items');
            return res.json();
        },
        enabled: !!token,
    });
};

export const useManualEnrichmentSteps = (token: string) => {
    const queryClient = useQueryClient();

    const createPlaylist = useMutation({
        mutationFn: async (name: string) => {
            const res = await fetch('/api/enrich/manual/create-playlist', {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ name })
            });
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                throw new Error(data.error || 'Failed to create enrichment playlist');
            }
            return res.json();
        }
    });

    const addTracks = useMutation({
        mutationFn: async ({ playlistId, uris }: { playlistId: string, uris: string[] }) => {
            const res = await fetch('/api/enrich/manual/add-to-playlist', {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ playlistId, uris })
            });
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                throw new Error(data.error || 'Failed to add tracks to enrichment playlist');
            }
            return res.json();
        }
    });

    const extractData = useMutation({
        mutationFn: async ({ playlistId, ids, lite }: { playlistId: string, ids: string[], lite?: boolean }) => {
            const res = await fetch('/api/enrich/manual/extract', {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ playlistId, ids, lite })
            });
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                throw new Error(data.error || 'Failed to harvest metadata from Spotify');
            }
            return res.json();
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['admin-status'] });
            queryClient.invalidateQueries({ queryKey: ['pending-enrichment'] });
            queryClient.invalidateQueries({ queryKey: ['missing-artists'] });
        }
    });

    const deletePlaylist = useMutation({
        mutationFn: async (playlistId: string) => {
            const res = await fetch('/api/enrich/manual/delete-playlist', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
                body: JSON.stringify({ playlistId })
            });
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                throw new Error(data.error || 'Failed to delete temporary playlist');
            }
            return res.json();
        }
    });

    return { createPlaylist, addTracks, extractData, deletePlaylist };
};

export const useMissingArtists = (token: string) => {
    return useQuery({
        queryKey: ['missing-artists', token],
        queryFn: async () => {
            const res = await fetch('/api/enrich/missing-artists', {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('Failed to fetch missing artists');
            return res.json();
        },
        enabled: !!token,
    });
};

export const useEnqueueProxyTracks = (token: string) => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (trackIds: string[]) => {
            const res = await fetch('/api/enrich/enqueue-proxy', {
                method: 'POST',
                headers: { 
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ trackIds })
            });
            if (!res.ok) throw new Error('Failed to enqueue proxy tracks');
            return res.json();
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['pending-enrichment'] });
            queryClient.invalidateQueries({ queryKey: ['admin-status'] });
            queryClient.invalidateQueries({ queryKey: ['missing-artists'] });
        }
    });
};

export const useEnqueueManualIds = (token: string) => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async ({ ids, type }: { ids: string[], type: string }) => {
            const res = await fetch('/api/enrich/manual/enqueue', {
                method: 'POST',
                headers: { 
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ ids, type })
            });
            if (!res.ok) throw new Error(await res.text());
            return res.json();
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['admin-status'] });
            queryClient.invalidateQueries({ queryKey: ['pending-enrichment'] });
            queryClient.invalidateQueries({ queryKey: ['missing-artists'] });
        }
    });
};

export const useAuditLogs = (token: string, limit: number = 50) => {
    return useQuery({
        queryKey: ['audit-logs', token, limit],
        queryFn: async () => {
            const res = await fetch(`/api/admin/audit-logs?limit=${limit}`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (!res.ok) throw new Error(await res.text());
            return res.json() as Promise<{ logs: any[] }>;
        },
        refetchInterval: 5000 // Refresh every 5s while in Enrichment Lab
    });
};
