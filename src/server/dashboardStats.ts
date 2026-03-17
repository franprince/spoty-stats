import { db } from './db';

// Helper to calculate streaks
function calculateStreaks(dates: string[], todayStr: string) {
    if (dates.length === 0) return { current: 0, longest: 0 };
    
    let currentStreak = 1;
    let longest = 1;

    for (let i = 1; i < dates.length; i++) {
        const prev = new Date(dates[i - 1] + "T00:00:00Z");
        const curr = new Date(dates[i] + "T00:00:00Z");
        
        // Difference in days
        const diffTime = Math.abs(curr.getTime() - prev.getTime());
        const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24)); 
        
        if (diffDays === 1) {
            currentStreak++;
            longest = Math.max(longest, currentStreak);
        } else if (diffDays > 1) {
            currentStreak = 1;
        }
    }

    // Check if current streak extends to today/yesterday
    const lastDate = new Date(dates[dates.length - 1] + "T00:00:00Z");
    const today = new Date(todayStr + "T00:00:00Z");
    const diffTimeToday = Math.abs(today.getTime() - lastDate.getTime());
    const diffDaysToday = Math.round(diffTimeToday / (1000 * 60 * 60 * 24));
    
    let current = 0;
    if (diffDaysToday <= 1) {
        current = currentStreak;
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
        
        const dbToday = db.query(`SELECT date('now', $mod) as today`).get({ $mod: modifier }) as { today: string };
        stats.streaks = calculateStreaks(playDays.map(d => d.play_date), dbToday.today);

        // 3. Time-of-Day Vibe (Morning: 6-12, Afternoon: 12-18, Evening: 18-24, Night: 0-6)
        const vibeQuery = `
            SELECT 
                CASE 
                    WHEN CAST(strftime('%H', played_at, $mod) AS INTEGER) BETWEEN 6 AND 11 THEN 'Morning'
                    WHEN CAST(strftime('%H', played_at, $mod) AS INTEGER) BETWEEN 12 AND 17 THEN 'Afternoon'
                    WHEN CAST(strftime('%H', played_at, $mod) AS INTEGER) BETWEEN 18 AND 23 THEN 'Evening'
                    ELSE 'Night'
                END as time_of_day,
                COALESCE(aa.canonical_id, ph.artist_ids) as resolved_id,
                MIN(ph.artist_names) as artist_names,
                COUNT(*) as play_count
            FROM play_history ph
            LEFT JOIN artist_aliases aa ON aa.source_id = TRIM(SUBSTR(ph.artist_ids, 1, INSTR(ph.artist_ids || ',', ',') - 1))
            GROUP BY time_of_day, resolved_id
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
        // Join track_aliases to merge duplicate Spotify IDs for the same song (e.g. single vs album release)
        stats.forgotten_favorites = db.query(`
            SELECT 
                MIN(track_name) as track_name,
                MIN(artist_names) as artist_names,
                MIN(album_image) as album_image,
                COUNT(*) as play_count,
                MAX(played_at) as last_play
            FROM play_history ph
            GROUP BY COALESCE(
                (SELECT canonical_id FROM track_aliases WHERE source_id = ph.track_id),
                ph.track_id
            )
            HAVING COUNT(*) > 100 AND last_play < datetime('now', '-1 year')
            ORDER BY play_count DESC
            LIMIT 6
        `).all();

        // 5. One-Hit Wonders
        stats.one_hit_wonders = db.query(`
            SELECT 
                a.artist_names, 
                a.track_name, 
                a.album_image, 
                a.track_plays as play_count, 
                t.total_plays,
                t.distinct_tracks
            FROM (
                SELECT artist_names, track_name, album_image, COUNT(*) as track_plays
                FROM play_history
                GROUP BY artist_names, track_name
            ) a
            JOIN (
                SELECT artist_names, SUM(track_plays) as total_plays, COUNT(track_name) as distinct_tracks, MAX(track_plays) as max_track_plays
                FROM (
                    SELECT artist_names, track_name, COUNT(*) as track_plays
                    FROM play_history
                    GROUP BY artist_names, track_name
                )
                GROUP BY artist_names
            ) t ON a.artist_names = t.artist_names AND a.track_plays = t.max_track_plays
            WHERE t.total_plays > 10 AND (CAST(t.max_track_plays AS REAL) / t.total_plays) >= 0.95
            ORDER BY t.total_plays DESC
            LIMIT 8
        `).all();

        // 6. New Discoveries per Month
        stats.new_discoveries = db.query(`
            SELECT strftime('%Y-%m', first_play, $mod) as month, COUNT(*) as discoveries 
            FROM (
                SELECT COALESCE(aa.canonical_id, TRIM(SUBSTR(ph.artist_ids, 1, INSTR(ph.artist_ids || ',', ',') - 1))) as resolved_id, MIN(ph.played_at) as first_play 
                FROM play_history ph
                LEFT JOIN artist_aliases aa ON aa.source_id = TRIM(SUBSTR(ph.artist_ids, 1, INSTR(ph.artist_ids || ',', ',') - 1))
                GROUP BY resolved_id
            ) 
            GROUP BY month 
            ORDER BY month ASC
        `).all({ $mod: modifier });

        // 7. Artist Loyalty vs. Exploration
        const artistPlays = db.query(`
            SELECT COALESCE(aa.canonical_id, TRIM(SUBSTR(ph.artist_ids, 1, INSTR(ph.artist_ids || ',', ',') - 1))) as resolved_id,
                   MIN(ph.artist_names) as artist_names,
                   SUM(COALESCE(ph.duration_ms, 180000)) as total_ms 
            FROM play_history ph
            LEFT JOIN artist_aliases aa ON aa.source_id = TRIM(SUBSTR(ph.artist_ids, 1, INSTR(ph.artist_ids || ',', ',') - 1))
            GROUP BY resolved_id 
            ORDER BY total_ms DESC
        `).all() as any[];
        
        const totalMs = artistPlays.reduce((sum, a) => sum + a.total_ms, 0);
        const top5Ms = artistPlays.slice(0, 5).reduce((sum, a) => sum + a.total_ms, 0);
        stats.loyalty = {
            total_duration_ms: totalMs,
            top_5_duration_ms: top5Ms,
            top_5_percentage: totalMs > 0 ? (top5Ms / totalMs) : 0
        };

        // 8. Weekend vs. Weekday Persona
        const personaQuery = `
            SELECT 
                CASE WHEN CAST(strftime('%w', played_at, $mod) AS INTEGER) IN (0, 6) THEN 'Weekend' ELSE 'Weekday' END as day_type,
                COALESCE(aa.canonical_id, TRIM(SUBSTR(ph.artist_ids, 1, INSTR(ph.artist_ids || ',', ',') - 1))) as resolved_id,
                MIN(ph.artist_names) as artist_names,
                COUNT(*) as play_count
            FROM play_history ph
            LEFT JOIN artist_aliases aa ON aa.source_id = TRIM(SUBSTR(ph.artist_ids, 1, INSTR(ph.artist_ids || ',', ',') - 1))
            GROUP BY day_type, resolved_id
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

        // 9. Peak Activity Day & Hour
        const peakActivity = db.query(`
            SELECT 
                CAST(strftime('%w', played_at, $mod) AS INTEGER) as day_of_week,
                CAST(strftime('%H', played_at, $mod) AS INTEGER) as hour_of_day,
                COUNT(*) as play_count
            FROM play_history
            GROUP BY day_of_week, hour_of_day
            ORDER BY play_count DESC
            LIMIT 1
        `).get({ $mod: modifier }) as any;
        stats.peak_activity = peakActivity || { day_of_week: 0, hour_of_day: 0, play_count: 0 };

        // 10. Binge Sessions
        const bingeSessions = db.query(`
            WITH time_diffs AS (
                SELECT 
                    played_at,
                    COALESCE(duration_ms, 180000) as duration_ms,
                    LAG(datetime(played_at, '+' || CAST((COALESCE(duration_ms, 180000)/1000) AS INTEGER) || ' seconds')) OVER (ORDER BY played_at) as prev_end
                FROM play_history
            ),
            session_starts AS (
                SELECT 
                    played_at,
                    duration_ms,
                    CASE WHEN prev_end IS NULL OR (julianday(played_at) - julianday(prev_end)) * 24 * 60 > 15 THEN 1 ELSE 0 END as is_new_session
                FROM time_diffs
            ),
            sessions AS (
                SELECT 
                    played_at,
                    duration_ms,
                    SUM(is_new_session) OVER (ORDER BY played_at) as session_id
                FROM session_starts
            )
            SELECT 
                session_id, 
                COUNT(*) as tracks_played,
                SUM(duration_ms) as total_duration_ms,
                MIN(played_at) as session_start,
                MAX(played_at) as session_end
            FROM sessions
            GROUP BY session_id
            ORDER BY total_duration_ms DESC
            LIMIT 1
        `).get() as any;
        stats.binge_sessions = bingeSessions || { tracks_played: 0, total_duration_ms: 0 };

        // 11. The Repeat Offender (Top 8 tracks in a single day)
        stats.repeat_offender = db.query(`
            WITH daily_plays AS (
                SELECT 
                    date(played_at, $mod) as play_date,
                    track_id,
                    track_name,
                    artist_names,
                    album_image,
                    COUNT(*) as daily_plays
                FROM play_history
                GROUP BY play_date, track_id
            ),
            ranked_plays AS (
                SELECT *, ROW_NUMBER() OVER(PARTITION BY track_name, artist_names ORDER BY daily_plays DESC) as rn
                FROM daily_plays
            )
            SELECT play_date, track_id, track_name, artist_names, album_image, daily_plays
            FROM ranked_plays
            WHERE rn = 1
            ORDER BY daily_plays DESC
            LIMIT 8
        `).all({ $mod: modifier });

        // 12. Album Purist vs. Playlist Surfer
        const puristStats = db.query(`
            WITH transitions AS (
                SELECT 
                    album_name,
                    LAG(album_name) OVER (ORDER BY played_at) as prev_album
                FROM play_history
                WHERE album_name IS NOT NULL
            )
            SELECT 
                SUM(CASE WHEN album_name = prev_album THEN 1 ELSE 0 END) as sequential_plays,
                COUNT(*) as total_plays
            FROM transitions
        `).get() as any;
        stats.album_purist = {
            sequential_plays: puristStats?.sequential_plays || 0,
            total_plays: puristStats?.total_plays || 0,
            purist_ratio: (puristStats?.total_plays || 0) > 0 ? (puristStats?.sequential_plays / puristStats?.total_plays) : 0
        };

        // 13. Genre / Artist Hopping Frequency (Distinct artists per hour)
        const hoppingStats = db.query(`
            WITH hourly_plays AS (
                SELECT strftime('%Y-%m-%d %H', ph.played_at, $mod) as hour_bucket, a.genres
                FROM play_history ph
                LEFT JOIN artists a ON a.id = TRIM(SUBSTR(ph.artist_ids, 1, INSTR(ph.artist_ids || ',', ',') - 1))
                WHERE a.genres IS NOT NULL AND a.genres != '[]'
            )
            SELECT AVG(unique_genres) as genre_hopping_rate
            FROM (
                SELECT hour_bucket, COUNT(DISTINCT genres) as unique_genres
                FROM hourly_plays
                GROUP BY hour_bucket
                HAVING COUNT(*) > 3
            )
        `).get({ $mod: modifier }) as any;
        stats.genre_hopping = hoppingStats?.genre_hopping_rate || 0;

        // 14. Obscurity Score
        const popularityStats = db.query(`
            SELECT 
                AVG(popularity) as avg_popularity,
                SUM(CASE WHEN popularity < 30 THEN 1 ELSE 0 END) as obscure_plays,
                COUNT(*) as total_plays_with_pop
            FROM play_history
            WHERE popularity IS NOT NULL AND popularity > 0
        `).get() as any;
        stats.obscurity = {
            avg_popularity: popularityStats?.avg_popularity || 0,
            obscure_plays: popularityStats?.obscure_plays || 0,
            total_plays: popularityStats?.total_plays_with_pop || 0,
            obscurity_ratio: (popularityStats?.total_plays_with_pop || 0) > 0 ? (popularityStats?.obscure_plays / popularityStats?.total_plays_with_pop) : 0
        };

        // 15. Seasonal Soundtracks
        const seasonQuery = `
            SELECT 
                CASE 
                    WHEN CAST(strftime('%m', played_at, $mod) AS INTEGER) IN (12, 1, 2) THEN 'Winter'
                    WHEN CAST(strftime('%m', played_at, $mod) AS INTEGER) IN (3, 4, 5) THEN 'Spring'
                    WHEN CAST(strftime('%m', played_at, $mod) AS INTEGER) IN (6, 7, 8) THEN 'Summer'
                    WHEN CAST(strftime('%m', played_at, $mod) AS INTEGER) IN (9, 10, 11) THEN 'Autumn'
                END as season,
                COALESCE(aa.canonical_id, TRIM(SUBSTR(ph.artist_ids, 1, INSTR(ph.artist_ids || ',', ',') - 1))) as resolved_id,
                MIN(ph.artist_names) as artist_names,
                COUNT(*) as play_count
            FROM play_history ph
            LEFT JOIN artist_aliases aa ON aa.source_id = TRIM(SUBSTR(ph.artist_ids, 1, INSTR(ph.artist_ids || ',', ',') - 1))
            GROUP BY season, resolved_id
        `;
        const seasonal = db.query(seasonQuery).all({ $mod: modifier }) as any[];
        const seasonResult: Record<string, { artist: string, count: number }> = {
            Winter: { artist: '-', count: 0 },
            Spring: { artist: '-', count: 0 },
            Summer: { artist: '-', count: 0 },
            Autumn: { artist: '-', count: 0 }
        };
        for (const s of seasonal) {
            if (s.play_count > seasonResult[s.season].count) {
                seasonResult[s.season] = { artist: s.artist_names, count: s.play_count };
            }
        }
        stats.seasonal = seasonResult;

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
