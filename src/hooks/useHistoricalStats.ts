import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';

export const useHistoricalStats = (token?: string) => {
    const [stats, setStats] = useState<{ total_plays: number, tracks: any[] } | null>(null);
    const [loading, setLoading] = useState(false);

    const fetchStats = async () => {
        setLoading(true);
        try {
            const res = await fetch('http://localhost:3005/api/stats');
            if (res.ok) {
                const data = await res.json();
                setStats(data);
            }
        } catch (e) {
            console.error('Failed to fetch historical stats:', e);
        } finally {
            setLoading(false);
        }
    };

    const triggerSync = async (authToken: string) => {
        try {
            await fetch('http://localhost:3005/api/sync', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: authToken })
            });
        } catch (e) {
            console.error('Failed to trigger sync:', e);
        } finally {
            fetchStats();
        }
    };

    useEffect(() => {
        fetchStats();
        if (token) {
            triggerSync(token);
        }
        const interval = setInterval(fetchStats, 10000); // refresh stats every 10s
        return () => clearInterval(interval);
    }, [token]);

    return { stats, loading };
};

export const useArtistLocalStats = (artistName: string | null) => {
    return useQuery({
        queryKey: ['artist-local-stats', artistName],
        queryFn: async () => {
            const result = await fetch(`http://localhost:3005/api/artist-stats?name=${encodeURIComponent(artistName!)}`);
            if (!result.ok) throw new Error('Failed to fetch local artist stats');
            return result.json();
        },
        enabled: !!artistName,
    });
};

export const useEveryNoiseGenres = (artistId: string | null, artistName: string | null) => {
    return useQuery({
        queryKey: ['everynoise-genres', artistId, artistName],
        queryFn: async () => {
            const result = await fetch(`http://localhost:3005/api/everynoise-genres?id=${artistId}&name=${encodeURIComponent(artistName!)}`);
            if (!result.ok) throw new Error('Failed to fetch Everynoise genres');
            return result.json();
        },
        enabled: !!artistId && !!artistName,
        staleTime: Infinity, // Genres rarely change, don't refetch on focus
    });
};
