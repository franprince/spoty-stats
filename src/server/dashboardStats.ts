import { db } from './db';

// Helper to calculate streaks
function calculateStreaks(dates: string[]) {
    if (dates.length === 0) return { current: 0, longest: 0 };
    
    let current = 1;
    let longest = 1;
    let currentStreak = 1;

    for (let i = 1; i < dates.length; i++) {
        const prev = new Date(dates[i - 1]);
        const curr = new Date(dates[i]);
        
        // Difference in days
        const diffTime = Math.abs(curr.getTime() - prev.getTime());
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)); 
        
        if (diffDays === 1) {
            currentStreak++;
            longest = Math.max(longest, currentStreak);
        } else if (diffDays > 1) {
            currentStreak = 1;
        }
    }

    // Check if current streak extends to today/yesterday
    const lastDate = new Date(dates[dates.length - 1]);
    const today = new Date();
    const diffTimeToday = Math.abs(today.getTime() - lastDate.getTime());
    const diffDaysToday = Math.ceil(diffTimeToday / (1000 * 60 * 60 * 24));
    
    if (diffDaysToday <= 1) {
        current = currentStreak;
    } else {
        current = 0;
    }

    return { current, longest };
}

export const calculateAndCacheDashboardStats = (tzOffset: string = '+00:00', force: boolean = false) => {
    const today = new Date().toISOString().split('T')[0]; // UTC date
    
    // Check if already calculated today (and not forcing a manual refresh)
    if (!force) {
        const cached = db.query(`SELECT scheduled_for_date FROM global_stats_cache WHERE key = 'dashboard_stats'`).get() as { scheduled_for_date: string } | null;
        if (cached && cached.scheduled_for_date === today) {
            console.log('[STATS] Dashboard stats already cached for today. Skipping.');
            return;
        }
    }

    console.log('[STATS] Calculating 10 new complex dashboard statistics...');
    const modifier = tzOffset.includes(':') ? tzOffset : `${tzOffset} hours`;

    try {
        const stats: any = {};

        // 1. Skip Ratio
        const skipStats = db.query(`
            SELECT 
                COUNT(*) as total_plays,
                SUM(CASE WHEN duration_ms IS NOT NULL AND (duration_ms < 30000 OR duration_ms < 0.1 * (SELECT duration_ms FROM tracks WHERE tracks.id = play_history.track_id LIMIT 1)) THEN 1 ELSE 0 END) as skips
            FROM play_history
        `).get() as any;
        stats.skip_ratio = {
            total: skipStats.total_plays,
            skips: skipStats.skips,
            ratio: skipStats.total_plays > 0 ? (skipStats.skips / skipStats.total_plays) : 0
        };

        // 2. Listening Streak
        const playDays = db.query(`
            SELECT DISTINCT date(played_at, $mod) as play_date 
            FROM play_history 
            ORDER BY play_date ASC
        `).all({ $mod: modifier }) as { play_date: string }[];
        
        stats.streaks = calculateStreaks(playDays.map(d => d.play_date));

        // 3. Time-of-Day Vibe (Morning: 6-12, Afternoon: 12-18, Evening: 18-24, Night: 0-6)
        const vibeQuery = `
            SELECT 
                CASE 
                    WHEN CAST(strftime('%H', played_at, $mod) AS INTEGER) BETWEEN 6 AND 11 THEN 'Morning'
                    WHEN CAST(strftime('%H', played_at, $mod) AS INTEGER) BETWEEN 12 AND 17 THEN 'Afternoon'
                    WHEN CAST(strftime('%H', played_at, $mod) AS INTEGER) BETWEEN 18 AND 23 THEN 'Evening'
                    ELSE 'Night'
                END as time_of_day,
                artist_names,
                COUNT(*) as play_count
            FROM play_history
            GROUP BY time_of_day, artist_names
        `;
        const vibes = db.query(vibeQuery).all({ $mod: modifier }) as any[];
        
        // Get top artist per time of day
        const vibeResult: Record<string, { artist: string, count: number }> = {
            Morning: { artist: '-', count: 0 },
            Afternoon: { artist: '-', count: 0 },
            Evening: { artist: '-', count: 0 },
            Night: { artist: '-', count: 0 }
        };
        
        for (const v of vibes) {
            if (v.play_count > vibeResult[v.time_of_day].count) {
                vibeResult[v.time_of_day] = { artist: v.artist_names, count: v.play_count };
            }
        }
        stats.time_of_day_vibe = vibeResult;

        // 4. Forgotten Favorites
        stats.forgotten_favorites = db.query(`
            SELECT track_name, artist_names, album_image, COUNT(*) as play_count, MAX(played_at) as last_play
            FROM play_history
            WHERE played_at < datetime('now', '-30 days')
            GROUP BY track_id
            HAVING COUNT(*) > 10 AND last_play < datetime('now', '-30 days')
            ORDER BY play_count DESC
            LIMIT 5
        `).all();

        // 5. One-Hit Wonders
        stats.one_hit_wonders = db.query(`
            SELECT artist_names, track_name, album_image, COUNT(*) as play_count, COUNT(DISTINCT track_id) as distinct_tracks
            FROM play_history
            GROUP BY artist_names
            HAVING distinct_tracks = 1 AND play_count > 5
            ORDER BY play_count DESC
            LIMIT 5
        `).all();

        // 6. New Discoveries per Month
        stats.new_discoveries = db.query(`
            SELECT strftime('%Y-%m', first_play, $mod) as month, COUNT(*) as discoveries 
            FROM (
                SELECT artist_names, MIN(played_at) as first_play 
                FROM play_history 
                GROUP BY artist_names
            ) 
            GROUP BY month 
            ORDER BY month ASC
        `).all({ $mod: modifier });

        // 7. Artist Loyalty vs. Exploration
        const artistPlays = db.query(`
            SELECT artist_names, COUNT(*) as play_count 
            FROM play_history 
            GROUP BY artist_names 
            ORDER BY play_count DESC
        `).all() as any[];
        
        const totalP = artistPlays.reduce((sum, a) => sum + a.play_count, 0);
        const top5P = artistPlays.slice(0, 5).reduce((sum, a) => sum + a.play_count, 0);
        stats.loyalty = {
            total_plays: totalP,
            top_5_plays: top5P,
            top_5_percentage: totalP > 0 ? (top5P / totalP) : 0
        };

        // 8. Weekend vs. Weekday Persona
        const personaQuery = `
            SELECT 
                CASE WHEN CAST(strftime('%w', played_at, $mod) AS INTEGER) IN (0, 6) THEN 'Weekend' ELSE 'Weekday' END as day_type,
                artist_names,
                COUNT(*) as play_count
            FROM play_history
            GROUP BY day_type, artist_names
        `;
        const personas = db.query(personaQuery).all({ $mod: modifier }) as any[];
        const personaResult: Record<string, { artist: string, count: number }> = {
            Weekend: { artist: '-', count: 0 },
            Weekday: { artist: '-', count: 0 }
        };
        for (const p of personas) {
            if (p.play_count > personaResult[p.day_type].count) {
                personaResult[p.day_type] = { artist: p.artist_names, count: p.play_count };
            }
        }
        stats.personas = personaResult;

        // Save to cache
        const jsonPayload = JSON.stringify(stats);
        db.query(`
            INSERT OR REPLACE INTO global_stats_cache (key, data, last_calculated_at, scheduled_for_date)
            VALUES (?, ?, ?, ?)
        `).run('dashboard_stats', jsonPayload, new Date().toISOString(), today);

        console.log('[STATS] Successfully cached new dashboard stats.');
        return stats;

    } catch (e) {
        console.error('[STATS] Error calculating dashboard stats:', e);
        throw e;
    }
};

export const getCachedDashboardStats = () => {
    const cached = db.query(`SELECT data, last_calculated_at FROM global_stats_cache WHERE key = 'dashboard_stats'`).get() as { data: string, last_calculated_at: string } | null;
    if (cached) {
        return { data: JSON.parse(cached.data), last_calculated_at: cached.last_calculated_at };
    }
    return null;
};
