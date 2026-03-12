import { coolifyServe } from '../../modules/coolify-adapter';
import { join } from 'node:path';
import { initDb, db } from './db';
import { syncRecentActivity } from './sync';
import { verifySpotifyToken } from './auth';

// initDb will be called after coolifyServe to ensure DB_PATH is set

let syncInterval: ReturnType<typeof setInterval> | null = null;
let isSyncing = false;

const updateWeeklyChampions = (modifier: string) => {
    console.log('[STATS] Calculating finished weekly champions...');
    try {
        db.query(`
            INSERT OR REPLACE INTO weekly_champions (week, track_id, track_name, artist_names, album_image, play_count)
            WITH WeeklyStats AS (
                SELECT 
                    strftime('%Y-W%W', played_at, $modifier) as week,
                    track_id,
                    track_name,
                    artist_names,
                    album_image,
                    COUNT(*) as play_count
                FROM play_history
                GROUP BY week, track_id
            ),
            RankedWeekly AS (
                SELECT *,
                       ROW_NUMBER() OVER (PARTITION BY week ORDER BY play_count DESC) as rank
                FROM WeeklyStats
            )
            SELECT week, track_id, track_name, artist_names, album_image, play_count
            FROM RankedWeekly
            WHERE rank = 1 AND week < strftime('%Y-W%W', 'now', $modifier)
        `).run({ $modifier: modifier });
        console.log('[STATS] Weekly champions cache updated (finished weeks only).');
    } catch (e) {
        console.error('[STATS] Weekly champion calculation failed:', e);
    }
};

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const SSR_CACHE = new Map<string, { html: string, expires: number }>();
const REVALIDATE_TIME = 5 * 60 * 1000; // 5 minutes

// Initialize DB BEFORE starting the server
initDb();
updateWeeklyChampions('+00:00'); // Initial calculation of finished weeks

const INTERNAL_PORT = 3006;
const INTERNAL_SECRET = process.env.INTERNAL_SECRET || 'dev-secret-123';

Bun.serve({
    port: INTERNAL_PORT,
    hostname: '127.0.0.1',
    async fetch(req) {
        const url = new URL(req.url);
        const secret = req.headers.get('X-Internal-Secret');

        if (secret !== INTERNAL_SECRET) {
            return new Response(JSON.stringify({ error: 'Unauthorized Internal Access' }), { status: 401 });
        }

        const jsonResponse = (data: any, status = 200) => new Response(JSON.stringify(data), {
            status,
            headers: { 'Content-Type': 'application/json' }
        });

        // -- RESET DATABASE (NUCLEAR OPTION) --
        if (req.method === 'DELETE' && url.pathname === '/api/reset') {
            try {
                const { resetDb } = await import('./db');
                resetDb();
                return jsonResponse({ message: 'Database reset successfully' });
            } catch (err: any) {
                return jsonResponse({ error: err.message }, 500);
            }
        }

        // -- SYNC --
        if (req.method === 'POST' && url.pathname === '/api/sync') {
            const body = await req.json();
            const token = body.token;
            if (!token) return jsonResponse({ error: 'Missing token' }, 400);

            if (isSyncing) {
                return jsonResponse({ message: 'Sync already in progress...' });
            }

            const runSync = async (t: string) => {
                if (isSyncing) return;
                isSyncing = true;
                try {
                    await syncRecentActivity(t);
                    // Update weekly champions after sync
                    updateWeeklyChampions('+00:00'); // Default modifier for background sync
                } catch (e) {
                    console.error('Sync failed:', e);
                } finally {
                    isSyncing = false;
                }
            };

            runSync(token);
            
            if (syncInterval) clearInterval(syncInterval);
            syncInterval = setInterval(() => {
                console.log('[CRON] Running hourly background sync...');
                runSync(token);
            }, 60 * 60 * 1000);

            return jsonResponse({ message: 'Sync started/scheduled...' });
        }

        // -- STATS SUMMARY --
        if (req.method === 'GET' && url.pathname === '/api/stats/summary') {
            const row = db.query(`
                SELECT 
                    CAST(COUNT(*) AS INTEGER) as total_plays,
                    CAST(SUM(duration_ms) AS INTEGER) as total_ms,
                    CAST(COUNT(DISTINCT track_id) AS INTEGER) as unique_tracks,
                    CAST(COUNT(DISTINCT artist_names) AS INTEGER) as unique_artists,
                    MIN(played_at) as first_play,
                    MAX(played_at) as last_play
                FROM play_history
            `).get() as any;
            return jsonResponse({
                total_plays: Number(row.total_plays || 0),
                total_ms: Number(row.total_ms || 0),
                unique_tracks: Number(row.unique_tracks || 0),
                unique_artists: Number(row.unique_artists || 0),
                first_play: row.first_play,
                last_play: row.last_play
            });
        }

        // -- TOP ITEMS --
        if (req.method === 'GET' && url.pathname === '/api/stats/top-items') {
            const type = url.searchParams.get('type') || 'tracks';
            const limit = parseInt(url.searchParams.get('limit') || '50');

            if (type === 'artists') {
                const artists = db.query(`
                    SELECT 
                        ph.artist_names as name, 
                        COALESCE(a.image, t.album_image, ph.album_image) as album_image, 
                        CAST(COUNT(*) AS INTEGER) as play_count
                    FROM play_history ph
                    LEFT JOIN tracks t ON ph.track_id = t.id
                    LEFT JOIN artists a ON a.id = SUBSTR(ph.artist_ids, 1, INSTR(ph.artist_ids || ',', ',') - 1)
                    GROUP BY ph.artist_names
                    ORDER BY play_count DESC
                    LIMIT $limit
                `).all({ $limit: limit });
                return jsonResponse(artists.map((a: any) => ({ ...a, play_count: Number(a.play_count) })));
            }

            if (type === 'albums') {
                const albums = db.query(`
                    SELECT 
                        COALESCE(NULLIF(ph.album_name, ''), ph.track_name) as name, 
                        COALESCE(t.album_image, ph.album_image) as album_image, 
                        CAST(COUNT(*) AS INTEGER) as play_count
                    FROM play_history ph
                    LEFT JOIN tracks t ON ph.track_id = t.id
                    GROUP BY name, ph.artist_names
                    ORDER BY play_count DESC
                    LIMIT $limit
                `).all({ $limit: limit });
                return jsonResponse(albums.map((a: any) => ({ ...a, play_count: Number(a.play_count) })));
            }

            const tracks = db.query(`
                SELECT ph.track_name as name, ph.artist_names, COALESCE(t.album_image, ph.album_image) as album_image, CAST(COUNT(*) AS INTEGER) as play_count
                FROM play_history ph
                LEFT JOIN tracks t ON ph.track_id = t.id
                GROUP BY ph.track_id
                ORDER BY play_count DESC
                LIMIT $limit
            `).all({ $limit: limit });
            return jsonResponse(tracks.map((t: any) => ({ ...t, play_count: Number(t.play_count) })));
        }

        // -- TIME ANALYSIS --
        // ... (skipped, no album_image used here) ...

        // -- GENRE ANALYSIS --
        // ... (skipped, no album_image used here) ...

        // -- DIVERSITY INDEX --
        // ... (skipped, no album_image used here) ...

        // -- DISCOVERIES --
        if (req.method === 'GET' && url.pathname === '/api/stats/discoveries') {
            const discoveries = db.query(`
                SELECT 
                    ph.track_name, 
                    ph.artist_names, 
                    COALESCE(t.album_image, ph.album_image) as album_image, 
                    MIN(ph.played_at) as first_heard,
                    COUNT(*) as total_plays
                FROM play_history ph
                LEFT JOIN tracks t ON ph.track_id = t.id
                GROUP BY ph.track_id
                ORDER BY first_heard ASC
            `).all();

            return jsonResponse(discoveries.map((d: any) => ({
                ...d,
                total_plays: Number(d.total_plays)
            })));
        }

        // -- TOP TRACK RACE --
        if (req.method === 'GET' && url.pathname === '/api/stats/top-track-race') {
            const tz = url.searchParams.get('tz') || '+00:00';
            const modifier = tz.includes(':') ? tz : `${tz} hours`;

            // 1. Get daily play counts per track
            const dailyCounts = db.query(`
                SELECT 
                    date(ph.played_at, $modifier) as day,
                    ph.track_id,
                    ph.track_name,
                    COALESCE(t.album_image, ph.album_image) as album_image,
                    CAST(COUNT(*) AS INTEGER) as play_count
                FROM play_history ph
                LEFT JOIN tracks t ON ph.track_id = t.id
                GROUP BY day, ph.track_id
                ORDER BY day ASC
            `).all({ $modifier: modifier }) as any[];

            if (dailyCounts.length === 0) return jsonResponse([]);

            // 2. Identify "Contenders" (tracks that have been in the top 5 at any point)
            const trackTotals: Record<string, number> = {};
            
            dailyCounts.forEach(row => {
                const { track_id, play_count } = row;
                trackTotals[track_id] = (trackTotals[track_id] || 0) + play_count;
            });

            // Re-calculate to find contenders
            const tracksMetadata: Record<string, { name: string, image: string }> = {};
            const allDays = Array.from(new Set(dailyCounts.map(d => d.day))).sort();
            const runningTotals: Record<string, number> = {};
            const contenders = new Set<string>();

            allDays.forEach(day => {
                dailyCounts.filter(d => d.day === day).forEach(d => {
                    runningTotals[d.track_id] = (runningTotals[d.track_id] || 0) + d.play_count;
                    tracksMetadata[d.track_id] = { name: d.track_name, image: d.album_image };
                });

                // Get top 5 of THIS day to mark as contender
                const topOfDay = Object.entries(runningTotals)
                    .sort(([, a], [, b]) => b - a)
                    .slice(0, 5)
                    .map(([id]) => id);
                
                topOfDay.forEach(id => contenders.add(id));
            });

            // 3. Generate final time-series data for contenders
            const finalRunningTotals: Record<string, number> = {};
            const result = allDays.map(day => {
                const dayData: any = { day };
                dailyCounts.filter(d => d.day === day).forEach(d => {
                    finalRunningTotals[d.track_id] = (finalRunningTotals[d.track_id] || 0) + d.play_count;
                });

                contenders.forEach(id => {
                    dayData[id] = finalRunningTotals[id] || 0;
                });
                return dayData;
            });

            const tracksInfo = Array.from(contenders).map(id => ({
                id,
                name: tracksMetadata[id].name,
                image: tracksMetadata[id].image
            }));

            return jsonResponse({
                data: result,
                tracks: tracksInfo
            });
        }

        // -- WEEKLY TOP TRACK --
        if (req.method === 'GET' && url.pathname === '/api/stats/weekly-top-track') {
            const tz = url.searchParams.get('tz') || '+00:00';
            const modifier = tz.includes(':') ? tz : `${tz} hours`;

            const weeklyTopTracks = db.query(`
                WITH WeeklyStats AS (
                    SELECT 
                        strftime('%Y-W%W', ph.played_at, $modifier) as week,
                        ph.track_id,
                        ph.track_name,
                        ph.artist_names,
                        COALESCE(t.album_image, ph.album_image) as album_image,
                        COUNT(*) as play_count
                    FROM play_history ph
                    LEFT JOIN tracks t ON ph.track_id = t.id
                    GROUP BY week, ph.track_id
                ),
                RankedWeekly AS (
                    SELECT *,
                           ROW_NUMBER() OVER (PARTITION BY week ORDER BY play_count DESC) as rank
                FROM WeeklyStats
                )
                SELECT week, track_id, track_name, artist_names, album_image, play_count
                FROM RankedWeekly
                WHERE rank = 1
                ORDER BY week ASC
            `).all({ $modifier: modifier });

            return jsonResponse(weeklyTopTracks.map((row: any) => ({
                ...row,
                play_count: Number(row.play_count)
            })));
        }

        // -- WEEKLY PODIUM --
        if (req.method === 'GET' && url.pathname === '/api/stats/weekly-podium') {

            const weeklyPodium = db.query(`
                SELECT 
                    wc.track_id, 
                    wc.track_name, 
                    wc.artist_names, 
                    COALESCE(t.album_image, wc.album_image) as album_image, 
                    CAST(COUNT(*) AS INTEGER) as win_count,
                    (SELECT CAST(COUNT(*) AS INTEGER) FROM play_history ph WHERE ph.track_id = wc.track_id) as total_plays
                FROM weekly_champions wc
                LEFT JOIN tracks t ON wc.track_id = t.id
                GROUP BY wc.track_id
                ORDER BY win_count DESC
                LIMIT 10
            `).all();

            return jsonResponse(weeklyPodium);
        }

        const SPOTIFY_API = 'https://api.spotify.com/v1';

        // -- ENRICH METADATA --
        if (req.method === 'POST' && url.pathname === '/api/stats/enrich-metadata') {
            const body = await req.json();
            const token = body.token;
            if (!token) return jsonResponse({ error: 'Missing token' }, 400);

            // 1. Enrich Tracks
            const missingTracks = db.query(`
                SELECT id as track_id 
                FROM tracks 
                WHERE album_image IS NULL OR album_image = '' 
                   OR album_name IS NULL OR album_name = '' 
                   OR artist_ids IS NULL OR artist_ids = ''
                LIMIT 500
            `).all() as { track_id: string }[];

            let enrichedCount = 0;
            const batchSize = 50;

            if (missingTracks.length > 0) {
                for (let i = 0; i < missingTracks.length; i += batchSize) {
                    const batch = missingTracks.slice(i, i + batchSize).map(m => m.track_id);
                    try {
                        const res = await fetch(`${SPOTIFY_API}/tracks?ids=${batch.join(',')}`, {
                            headers: { Authorization: `Bearer ${token}` }
                        });

                        if (!res.ok) {
                            console.error(`[ENRICH] Tracks batch fetch failed: ${res.status}`);
                            continue;
                        }

                        const data = await res.json();
                        const tracks = data.tracks || [];

                        db.transaction(() => {
                            for (const track of tracks) {
                                if (!track) continue;
                                const artistIds = track.artists?.map((a: any) => a.id).join(', ');
                                
                                db.query(`
                                    UPDATE tracks 
                                    SET album_image = COALESCE(album_image, $image),
                                        album_name = COALESCE(album_name, $album_name),
                                        album_id = COALESCE(album_id, $album_id),
                                        artist_ids = COALESCE(artist_ids, $artist_ids)
                                    WHERE id = $track_id
                                `).run({
                                    $image: track.album?.images?.[0]?.url || null,
                                    $album_name: track.album?.name || null,
                                    $album_id: track.album?.id || null,
                                    $artist_ids: artistIds || null,
                                    $track_id: track.id
                                });

                                // Also upsert artists placeholder so they can be enriched later
                                if (track.artists) {
                                    for (const artist of track.artists) {
                                        db.query(`
                                            INSERT OR IGNORE INTO artists (id, name)
                                            VALUES ($id, $name)
                                        `).run({
                                            $id: artist.id,
                                            $name: artist.name
                                        });
                                    }
                                }
                                enrichedCount++;
                            }
                        })();
                    } catch (e) {
                        console.error(`[ENRICH] Tracks error:`, e);
                    }
                }
            }

            // 2. Enrich Artists
            const missingArtists = db.query(`
                SELECT id 
                FROM artists 
                WHERE image IS NULL OR image = ''
                LIMIT 500
            `).all() as { id: string }[];

            if (missingArtists.length > 0) {
                for (let i = 0; i < missingArtists.length; i += batchSize) {
                    const batch = missingArtists.slice(i, i + batchSize).map(m => m.id);
                    try {
                        const res = await fetch(`${SPOTIFY_API}/artists?ids=${batch.join(',')}`, {
                            headers: { Authorization: `Bearer ${token}` }
                        });

                        if (!res.ok) {
                            console.error(`[ENRICH] Artists batch fetch failed: ${res.status}`);
                            continue;
                        }

                        const data = await res.json();
                        const artists = data.artists || [];

                        db.transaction(() => {
                            for (const artist of artists) {
                                if (!artist) continue;
                                db.query(`
                                    UPDATE artists 
                                    SET image = $image, popularity = $popularity
                                    WHERE id = $id
                                `).run({
                                    $image: artist.images?.[0]?.url || null,
                                    $popularity: artist.popularity || 0,
                                    $id: artist.id
                                });
                            }
                        })();
                    } catch (e) {
                        console.error(`[ENRICH] Artists error:`, e);
                    }
                }
            }

            return jsonResponse({ message: `Enriched ${enrichedCount} items.` });
        }

        if (req.method === 'GET' && url.pathname === '/api/stats') {
            const stats = db.query(`
                SELECT ph.track_id, ph.track_name, ph.artist_names, COALESCE(t.album_image, ph.album_image) as album_image, COUNT(*) as play_count, ph.popularity
                FROM play_history ph
                LEFT JOIN tracks t ON ph.track_id = t.id
                GROUP BY ph.track_id
                ORDER BY play_count DESC
                LIMIT 100
            `).all();
            const totalPlays = db.query(`SELECT COUNT(*) as exact_count FROM play_history`).get() as { exact_count: number };
            return jsonResponse({ total_plays: totalPlays.exact_count, tracks: stats });
        }

        // -- HISTORY --
        if (req.method === 'GET' && url.pathname === '/api/history') {
            const limit = parseInt(url.searchParams.get('limit') || '100');
            const fromDate = url.searchParams.get('from');
            const toDate = url.searchParams.get('to');

            let query = `
                SELECT ph.played_at, ph.track_id, ph.track_name, ph.artist_names, COALESCE(t.album_image, ph.album_image) as album_image, ph.popularity 
                FROM play_history ph
                LEFT JOIN tracks t ON ph.track_id = t.id
                WHERE 1=1
            `;
            const params: any = { $limit: limit };
            if (fromDate) { query += ` AND ph.played_at >= $from`; params.$from = fromDate; }
            if (toDate) { query += ` AND ph.played_at <= $to`; params.$to = toDate; }
            query += ` ORDER BY ph.played_at DESC LIMIT $limit`;

            const history = db.query(query).all(params);
            return jsonResponse(history);
        }

        // -- ARTIST STATS --
        if (req.method === 'GET' && url.pathname === '/api/artist-stats') {
            const name = url.searchParams.get('name');
            if (!name) return jsonResponse({ error: 'Missing name param' }, 400);
            
            const stats = db.query(`
                SELECT 
                    CAST(COUNT(*) AS INTEGER) as total_plays, 
                    CAST(SUM(duration_ms) AS INTEGER) as total_ms,
                    MIN(played_at) as first_played, 
                    MAX(played_at) as last_played
                FROM play_history WHERE artist_names LIKE $name
            `).get({ $name: `%${name}%` }) as any;

            const topTracks = db.query(`
                SELECT ph.track_id, ph.track_name, COALESCE(t.album_image, ph.album_image) as album_image, CAST(COUNT(*) AS INTEGER) as play_count
                FROM play_history ph
                LEFT JOIN tracks t ON ph.track_id = t.id
                WHERE ph.artist_names LIKE $name
                GROUP BY ph.track_name
                ORDER BY play_count DESC
                LIMIT 20
            `).all({ $name: `%${name}%` });

            return jsonResponse({
                total_plays: Number(stats.total_plays || 0),
                total_ms: Number(stats.total_ms || 0),
                first_played: stats.first_played || null,
                last_played: stats.last_played || null,
                top_tracks: topTracks.map((t: any) => ({ 
                    ...t, 
                    play_count: Number(t.play_count) 
                }))
            });
        }

        // -- HOURLY ACTIVITY --
        if (req.method === 'GET' && url.pathname === '/api/activity-hourly') {
            const tz = url.searchParams.get('tz') || '+00:00';
            const modifier = tz.includes(':') ? tz : `${tz} hours`;

            const activity = db.query(`
                SELECT 
                    CAST(strftime('%H', played_at, $modifier) AS INTEGER) as hour,
                    CAST(COUNT(*) AS INTEGER) as count
                FROM play_history
                GROUP BY hour
                ORDER BY hour ASC
            `).all({ $modifier: modifier });
            
            const fullActivity = Array.from({ length: 24 }, (_, i) => {
                const existing = (activity as any[]).find(a => a.hour === i);
                return { hour: i, count: existing ? Number(existing.count) : 0 };
            });
            
            return jsonResponse(fullActivity);
        }

        // -- STOP ACTIVITY --
        if (req.method === 'GET' && url.pathname === '/api/activity-stops') {
            const tz = url.searchParams.get('tz') || '+00:00';
            const modifier = tz.includes(':') ? tz : `${tz} hours`;

            const stops = db.query(`
                SELECT 
                    hour, 
                    CAST(COUNT(*) AS INTEGER) as count 
                FROM (
                    SELECT 
                        CAST(strftime('%H', played_at, $modifier) AS INTEGER) as hour,
                        (julianday(played_at) - julianday(prev_played_at)) * 24 * 60 as time_between_ends,
                        duration_ms / 1000.0 / 60.0 as current_duration_mins
                    FROM (
                        SELECT 
                            played_at,
                            duration_ms,
                            LAG(played_at) OVER (ORDER BY played_at) as prev_played_at
                        FROM play_history
                    )
                    WHERE prev_played_at IS NOT NULL
                )
                WHERE 
                    CASE 
                        WHEN current_duration_mins IS NOT NULL THEN (time_between_ends - current_duration_mins) > 2
                        ELSE time_between_ends > 7
                    END
                GROUP BY hour
                ORDER BY hour ASC
            `).all({ $modifier: modifier });

            const fullStops = Array.from({ length: 24 }, (_, i) => {
                const existing = (stops as any[]).find(s => s.hour === i);
                return { hour: i, count: existing ? Number(existing.count) : 0 };
            });
            
            return jsonResponse(fullStops);
        }

        // -- DAILY TIMELINE --
        if (req.method === 'GET' && url.pathname === '/api/daily-timeline') {
            const dateStr = url.searchParams.get('date');
            const tz = url.searchParams.get('tz') || '+00:00';
            const modifier = tz.includes(':') ? tz : `${tz} hours`;

            if (!dateStr) return new Response('Date parameter is required', { status: 400 });

            const plays = db.query(`
                SELECT played_at, track_name, artist_names, duration_ms 
                FROM play_history 
                WHERE date(played_at, $modifier) = date($date)
                ORDER BY played_at ASC
            `).all({ $date: dateStr, $modifier: modifier }) as { played_at: string, track_name: string, artist_names: string, duration_ms: number | null }[];

            if (plays.length === 0) {
                return jsonResponse(Array.from({ length: 288 }, (_, i) => ({
                    time: i * 5,
                    state: 0,
                    track: null
                })));
            }

            const sessions: { start: number, end: number, tracks: { time: number, name: string }[] }[] = [];
            let currentSession: { start: number, end: number, tracks: { time: number, name: string }[] } | null = null;

            plays.forEach((play, index) => {
                const playTime = new Date(play.played_at).getTime();
                const duration = play.duration_ms || 3.5 * 60 * 1000;
                const startTime = playTime - duration;
                const trackInfo = { time: playTime, name: `${play.track_name} - ${play.artist_names}` };
                
                if (!currentSession) {
                    currentSession = { start: startTime, end: playTime, tracks: [trackInfo] };
                } else {
                    const prevPlay = plays[index - 1];
                    const prevTime = new Date(prevPlay.played_at).getTime();
                    
                    let isGap = false;
                    if (play.duration_ms) {
                        const gap = (startTime - prevTime) / 1000 / 60;
                        isGap = gap > 2;
                    } else {
                        const gap = (playTime - prevTime) / 1000 / 60;
                        isGap = gap > 7;
                    }

                    if (isGap) {
                        sessions.push(currentSession);
                        currentSession = { start: startTime, end: playTime, tracks: [trackInfo] };
                    } else {
                        currentSession.end = playTime;
                        currentSession.tracks.push(trackInfo);
                    }
                }
            });
            if (currentSession) sessions.push(currentSession);

            const tzNum = parseInt(tz);
            const dayStart = new Date(`${dateStr}T00:00:00Z`).getTime() - (tzNum * 60 * 60 * 1000);

            const timeline = Array.from({ length: 288 }, (_, i) => {
                const intervalTime = dayStart + i * 5 * 60 * 1000;
                const session = sessions.find(s => intervalTime >= s.start && intervalTime < s.end);
                
                let trackName = null;
                if (session) {
                    const closestTrack = session.tracks.reduce((prev, curr) => {
                        return (Math.abs(curr.time - intervalTime) < Math.abs(prev.time - intervalTime) ? curr : prev);
                    });
                    trackName = closestTrack.name;
                }

                return {
                    time: i * 5,
                    state: session ? 1 : 0,
                    track: trackName
                };
            });

            return jsonResponse(timeline);
        }

        // -- EXPORT --
        if (req.method === 'GET' && url.pathname === '/api/export') {
            const playHistory = db.query(`SELECT * FROM play_history`).all();
            const artistGenres = db.query(`SELECT * FROM artist_genres`).all();
            return jsonResponse({ play_history: playHistory, artist_genres: artistGenres, exported_at: new Date().toISOString() });
        }

        // -- IMPORT --
        if (req.method === 'POST' && url.pathname === '/api/import') {
            const body = await req.json();
            const { play_history, artist_genres } = body;
            let playsImported = 0;
            let genresImported = 0;

            if (play_history && Array.isArray(play_history)) {
                const insertPlay = db.query(`INSERT OR IGNORE INTO play_history (played_at, track_id, track_name, artist_names, album_image, popularity, duration_ms) VALUES ($played_at, $track_id, $track_name, $artist_names, $album_image, $popularity, $duration_ms)`);
                db.transaction(() => {
                    for (const item of play_history) {
                        try {
                            insertPlay.run({
                                $played_at: item.played_at,
                                $track_id: item.track_id,
                                $track_name: item.track_name,
                                $artist_names: item.artist_names,
                                $album_image: item.album_image,
                                $popularity: item.popularity,
                                $duration_ms: item.duration_ms
                            });
                            playsImported++;
                        } catch (e) {
                            console.warn(`[IMPORT] Failed to import track: ${item.track_name} at ${item.played_at}`, e);
                        }
                    }
                })();
            }

            if (artist_genres && Array.isArray(artist_genres)) {
                const insertGenre = db.query(`INSERT OR IGNORE INTO artist_genres (artist_name, genres) VALUES (?, ?)`);
                db.transaction(() => {
                    for (const item of artist_genres) {
                        try {
                            insertGenre.run(item.artist_name, item.genres);
                            genresImported++;
                        } catch (e) {
                            console.warn(`[IMPORT] Failed to import genres for: ${item.artist_name}`, e);
                        }
                    }
                })();
            }

            return jsonResponse({ message: 'Import processed', playsImported, genresImported });
        }

        // -- PLAYLISTS --
        if (req.method === 'GET' && url.pathname === '/api/playlists') {
            const ownerId = url.searchParams.get('ownerId');
            let query = `SELECT id, name, url, owner_id as ownerId FROM playlists`;
            const params: any = {};
            if (ownerId) {
                query += ` WHERE owner_id = $ownerId`;
                params.$ownerId = ownerId;
            }
            const playlists = db.query(query).all(params);
            return jsonResponse(playlists);
        }

        if (req.method === 'POST' && url.pathname === '/api/playlists') {
            const body = await req.json();
            const { id, name, url, ownerId } = body;
            if (!id || !name || !url || !ownerId) {
                return jsonResponse({ error: 'Missing required fields' }, 400);
            }
            db.run(`INSERT OR REPLACE INTO playlists (id, name, url, owner_id) VALUES (?, ?, ?, ?)`, [id, name, url, ownerId]);
            return jsonResponse({ message: 'Playlist saved' });
        }

        // -- SETTINGS --
        if (req.method === 'GET' && url.pathname === '/api/settings') {
            const settings = db.query(`SELECT key, value FROM user_settings`).all() as { key: string, value: string }[];
            const settingsMap = settings.reduce((acc, s) => ({ ...acc, [s.key]: s.value }), {});
            return jsonResponse(settingsMap);
        }

        if (req.method === 'POST' && url.pathname === '/api/settings') {
            const body = await req.json();
            const { key, value } = body;
            if (!key || value === undefined) {
                return jsonResponse({ error: 'Missing key or value' }, 400);
            }
            db.run(`INSERT OR REPLACE INTO user_settings (key, value) VALUES (?, ?)`, [key, value.toString()]);
            return jsonResponse({ message: 'Setting saved' });
        }

        return new Response("Not Found", { status: 404 });
    }
});

console.log(`[API] Internal private API running on http://127.0.0.1:${INTERNAL_PORT}`);

// --- PUBLIC PROXY SERVER ---
coolifyServe({
    port: 3005,
    hostname: '127.0.0.1',
    dataDir: 'data',
    staticDir: 'dist',
    skipIndexHtml: true,
    async fetch(req: Request) {
        try {
            const url = new URL(req.url);

            if (req.method === 'OPTIONS') {
                return new Response(null, { headers: CORS_HEADERS });
            }

            const jsonResponse = (data: any, status = 200) => new Response(JSON.stringify(data), {
                status,
                headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
            });

            // -- SSR HANDLING --
            if (!url.pathname.startsWith('/api/') && !url.pathname.includes('.')) {
                try {
                    const cookieHeader = req.headers.get('Cookie') || '';
                    const tokenMatch = cookieHeader.match(/spotify_access_token=([^;]+)/);
                    const token = tokenMatch ? tokenMatch[1] : null;
                    const cacheKey = `${token || 'guest'}:${url.pathname}`;

                    // Check Cache
                    const cached = SSR_CACHE.get(cacheKey);
                    if (cached && cached.expires > Date.now()) {
                        console.log(`[SSR] Cache Hit: ${cacheKey}`);
                        return new Response(cached.html, {
                            headers: { ...CORS_HEADERS, 'Content-Type': 'text/html' }
                        });
                    }

                    console.log(`[SSR] Rendering: ${cacheKey}`);
                    const { render } = await import('../entry-server');
                    const baseUrl = `http://127.0.0.1:${req.url.split(':').pop()?.split('/')[0] || 3005}`;
                    const { html: renderedHtml, dehydratedState } = await render(url.pathname, token, baseUrl);

                    // Load index.html template
                    const templatePath = join(process.cwd(), 'dist', 'index.html');
                    let template = '';
                    try {
                        template = await Bun.file(templatePath).text();
                    } catch (e) {
                        // Fallback to basic template if dist/index.html doesn't exist yet (dev mode)
                        template = `<!DOCTYPE html><html><head><title>Spoty Stats</title></head><body><div id="root"></div></body></html>`;
                    }

                    // Inject initial token and React Query state
                    const initialScripts = `
                        <script>
                            window.__INITIAL_TOKEN__ = ${token ? `'${token}'` : 'null'};
                            window.__REACT_QUERY_STATE__ = ${JSON.stringify(dehydratedState)};
                        </script>
                    `;
                    const finalHtml = template
                        .replace(/<div id="root">\s*<\/div>/, `<div id="root">${renderedHtml}</div>`)
                        .replace('</head>', `${initialScripts}</head>`);

                    // Store in Cache
                    SSR_CACHE.set(cacheKey, {
                        html: finalHtml,
                        expires: Date.now() + REVALIDATE_TIME
                    });

                    return new Response(finalHtml, {
                        headers: { ...CORS_HEADERS, 'Content-Type': 'text/html' }
                    });
                } catch (ssrErr: any) {
                    console.error('[SSR Error]', ssrErr);
                    // Fallthrough to normal serving if SSR fails
                }
            }

            // -- ARTIST STATS --
            if (req.method === 'GET' && url.pathname === '/api/artist-stats') {
                const artistId = url.searchParams.get('id');
                const artistName = url.searchParams.get('name');
                if (!artistId && !artistName) return jsonResponse({ error: 'Missing artist ID or name' }, 400);

                const stats = db.query(`
                    SELECT 
                        ph.track_id, 
                        ph.track_name, 
                        COALESCE(t.album_image, ph.album_image) as album_image, 
                        COUNT(*) as play_count
                    FROM play_history ph
                    LEFT JOIN tracks t ON ph.track_id = t.id
                    WHERE ph.track_id IN (
                        SELECT id FROM tracks WHERE artist_ids LIKE $query
                    ) OR ph.artist_names LIKE $query
                    GROUP BY ph.track_id
                    ORDER BY play_count DESC
                    LIMIT 20
                `).all({ $query: `%${artistId || artistName}%` });

                const totalPlays = db.query(`
                    SELECT COUNT(*) as count 
                    FROM play_history 
                    WHERE track_id IN (SELECT id FROM tracks WHERE artist_ids LIKE $query) 
                       OR artist_names LIKE $query
                `).get({ $query: `%${artistId || artistName}%` }) as { count: number };

                const artistInfo = db.query(`
                    SELECT * FROM artists WHERE id = $id OR name = $name LIMIT 1
                `).get({ $id: artistId || '', $name: artistName || '' }) as any;

                return jsonResponse({
                    total_plays: totalPlays.count,
                    top_tracks: stats,
                    artist: artistInfo
                });
            }

            // -- SPOTIFY PROXY --
            if (url.pathname.startsWith('/api/spotify/')) {
                try {
                    const spotifyPath = url.pathname.replace('/api/spotify/', '');
                    const spotifyUrl = `https://api.spotify.com/v1/${spotifyPath}${url.search}`;
                    
                    const authHeader = req.headers.get('Authorization');
                    if (!authHeader) {
                        return jsonResponse({ error: 'Unauthorized' }, 401);
                    }

                    // Cache daily for top items to avoid rate limits
                    const cacheablePaths = ['me', 'me/top/tracks', 'me/top/artists'];
                    const isCacheable = cacheablePaths.some(p => spotifyPath === p || spotifyPath.startsWith(p + '/'));
                    const cacheKey = `${spotifyPath}${url.search}`;

                    if (isCacheable) {
                        const cached = db.query(`
                            SELECT value FROM spotify_cache 
                            WHERE key = $key AND date(updated_at, 'localtime') = date('now', 'localtime')
                        `).get({ $key: cacheKey }) as { value: string } | null;

                        if (cached) {
                            console.log(`[PROXY] Cache Hit: ${cacheKey}`);
                            return new Response(cached.value, {
                                headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
                            });
                        }
                    }

                    console.log(`[PROXY] Spotify: ${spotifyUrl}`);
                    
                    let data: string;
                    let status: number;
                    let isOk: boolean;

                    try {
                        const spotifyRes = await fetch(spotifyUrl, {
                            method: req.method,
                            headers: {
                                'Authorization': authHeader,
                                'Content-Type': 'application/json'
                            },
                            body: req.method !== 'GET' && req.method !== 'HEAD' ? await req.text() : undefined
                        });

                        data = await spotifyRes.text();
                        status = spotifyRes.status;
                        isOk = spotifyRes.ok;

                        if (!isOk && isCacheable && (status >= 400)) {
                            throw new Error(`Spotify Error ${status}`);
                        }
                    } catch (fetchErr) {
                    if (isCacheable) {
                        console.warn(`[PROXY] Spotify Failed. Falling back to local history for ${spotifyPath}`);
                        
                        const timeRange = url.searchParams.get('time_range') || 'medium_term';
                        const limit = parseInt(url.searchParams.get('limit') || '20');
                        
                        let dateLimit = "date('now', '-100 years')";
                        if (timeRange === 'short_term') dateLimit = "date('now', '-4 weeks')";
                        if (timeRange === 'medium_term') dateLimit = "date('now', '-6 months')";

                        if (spotifyPath === 'me') {
                            const userRow = db.query("SELECT raw_json FROM users LIMIT 1").get() as { raw_json: string } | null;
                            if (userRow) {
                                data = userRow.raw_json;
                                const parsed = JSON.parse(data);
                                data = JSON.stringify({ ...parsed, local_fallback: true });
                                status = 200;
                                isOk = true;
                            } else {
                                throw fetchErr;
                            }
                        } else if (spotifyPath.includes('tracks')) {
                            const localTracks = db.query(`
                                SELECT 
                                    t.id, t.name, t.artist_names, t.album_name, 
                                    COALESCE(t.album_image, ph.album_image) as album_image,
                                    COUNT(*) as play_count
                                FROM play_history ph
                                LEFT JOIN tracks t ON ph.track_id = t.id
                                WHERE date(ph.played_at) >= ${dateLimit}
                                GROUP BY ph.track_id
                                ORDER BY play_count DESC
                                LIMIT $limit
                            `).all({ $limit: limit }) as any[];

                            const items = localTracks.map(t => ({
                                id: t.id,
                                name: t.name,
                                artists: [{ name: t.artist_names }],
                                album: { name: t.album_name, images: [{ url: t.album_image }] },
                                local_fallback: true
                            }));
                            data = JSON.stringify({ items });
                            status = 200;
                            isOk = true;
                        } else {
                            const localArtists = db.query(`
                                SELECT 
                                    COALESCE(SUBSTR(ph.artist_ids, 1, INSTR(ph.artist_ids || ',', ',') - 1), ph.artist_names) as id,
                                    ph.artist_names as name,
                                    COALESCE(a.image, t.album_image, ph.album_image) as image,
                                    COUNT(*) as play_count
                                FROM play_history ph
                                LEFT JOIN tracks t ON ph.track_id = t.id
                                LEFT JOIN artists a ON a.id = SUBSTR(ph.artist_ids, 1, INSTR(ph.artist_ids || ',', ',') - 1)
                                WHERE date(ph.played_at) >= ${dateLimit}
                                GROUP BY ph.artist_names
                                ORDER BY play_count DESC
                                LIMIT $limit
                            `).all({ $limit: limit }) as any[];

                            const items = localArtists.map(a => ({
                                id: a.id,
                                name: a.name,
                                images: [{ url: a.image }],
                                local_fallback: true
                            }));
                            data = JSON.stringify({ items });
                            status = 200;
                            isOk = true;
                        }
                    } else {
                        throw fetchErr;
                    }
                    }

                    if (isCacheable && isOk) {
                        db.query(`
                            INSERT OR REPLACE INTO spotify_cache (key, value, updated_at)
                            VALUES ($key, $value, CURRENT_TIMESTAMP)
                        `).run({ $key: cacheKey, $value: data });
                    }

                    return new Response(data, {
                        status: status,
                        headers: {
                            ...CORS_HEADERS,
                            'Content-Type': 'application/json'
                        }
                    });
                } catch (err: any) {
                    return jsonResponse({ error: err.message }, 500);
                }
            }

            // 1. Protected API Endpoints (require Spotify Token) - PROXIED to internal API
            if (url.pathname.startsWith('/api/')) {
                try {
                    // Verify token for all API calls
                    const user = await verifySpotifyToken(req);
                    console.log(`[AUTH] Authorized proxy request for: ${user.display_name} (${url.pathname})`);

                    // Proxy to internal server
                    const internalUrl = new URL(url.pathname + url.search, `http://127.0.0.1:${INTERNAL_PORT}`);

                    const proxyResponse = await fetch(internalUrl, {
                        method: req.method,
                        headers: {
                            'Content-Type': 'application/json',
                            'X-Internal-Secret': INTERNAL_SECRET
                        },
                        body: req.method !== 'GET' ? await req.text() : undefined
                    });

                    // CLEAN RESPONSE: Fully consume body and return a fresh Response
                    // This eliminates any possibility of duplicate headers or proto collisions
                    const bodyText = await proxyResponse.text();
                    return new Response(bodyText, {
                        status: proxyResponse.status,
                        headers: { 
                            ...CORS_HEADERS, 
                            'Content-Type': 'application/json' 
                        }
                    });

                } catch (err: any) {
                    console.error(`[Proxy Error] ${url.pathname}:`, err);
                    const status = (err.status === 401 || err.message?.includes('token') || err.message?.includes('401')) ? 401 : 500;
                    return jsonResponse({ error: err.message || 'Internal Server Error' }, status);
                }
            }

            return new Response("Not Found", { status: 404 });

        } catch (fatal: any) {
            console.error('[FATAL SERVER ERROR]', fatal);
            return new Response(JSON.stringify({ error: fatal.message }), { 
                status: 500,
                headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
            });
        }
    },
});

console.log('Spoty Stats ready at http://0.0.0.0:3005');
