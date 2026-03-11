import { coolifyServe } from 'coolify-adapter';
import { chromium } from 'playwright';
import { initDb, db } from './db';
import { syncRecentActivity } from './sync';
import { verifySpotifyToken } from './auth';

// initDb will be called after coolifyServe to ensure DB_PATH is set

let syncInterval: ReturnType<typeof setInterval> | null = null;

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

coolifyServe({
    port: 3005,
    dataDir: 'data',
    async fetch(req: Request) {
        const url = new URL(req.url);

        // Handle CORS preflight requests
        if (req.method === 'OPTIONS') {
            return new Response(null, { headers: CORS_HEADERS });
        }

        // Helper to return JSON responses with CORS
        const jsonResponse = (data: any, status = 200) => new Response(JSON.stringify(data), {
            status,
            headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
        });

        // 1. Unprotected / Public Endpoints
        // (None currently)

        // 2. Protected / Private Endpoints (require Spotify Token)
        if (url.pathname.startsWith('/api/')) {
            try {
                // Verify token for all API calls
                const user = await verifySpotifyToken(req);
                console.log(`[AUTH] Authorized request for: ${user.display_name} (${url.pathname})`);

                // -- SYNC --
                if (req.method === 'POST' && url.pathname === '/api/sync') {
                    const body = await req.json();
                    const token = body.token; // We use the body token for background sync
                    if (!token) return jsonResponse({ error: 'Missing token' }, 400);

                    syncRecentActivity(token).catch(e => console.error('Initial sync failed:', e));
                    if (syncInterval) clearInterval(syncInterval);
                    syncInterval = setInterval(() => {
                        console.log('[CRON] Running hourly background sync...');
                        syncRecentActivity(token).catch(e => console.error('Hourly sync failed:', e));
                    }, 60 * 60 * 1000);

                    return jsonResponse({ message: 'Hourly sync started...' });
                }

                // -- STATS --
                if (req.method === 'GET' && url.pathname === '/api/stats') {
                    const stats = db.query(`
                        SELECT track_id, track_name, artist_names, album_image, COUNT(*) as play_count, popularity
                        FROM play_history
                        GROUP BY track_id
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

                    let query = `SELECT played_at, track_id, track_name, artist_names, album_image, popularity FROM play_history WHERE 1=1`;
                    const params: any = { $limit: limit };
                    if (fromDate) { query += ` AND played_at >= $from`; params.$from = fromDate; }
                    if (toDate) { query += ` AND played_at <= $to`; params.$to = toDate; }
                    query += ` ORDER BY played_at DESC LIMIT $limit`;

                    const history = db.query(query).all(params);
                    return jsonResponse(history);
                }

                // -- ARTIST STATS --
                if (req.method === 'GET' && url.pathname === '/api/artist-stats') {
                    const name = url.searchParams.get('name');
                    if (!name) return jsonResponse({ error: 'Missing name param' }, 400);
                    const stats = db.query(`
                        SELECT COUNT(*) as total_plays, MIN(played_at) as first_played, MAX(played_at) as last_played
                        FROM play_history WHERE artist_names LIKE $name
                    `).get({ $name: `%${name}%` }) as any;
                    return jsonResponse({
                        total_plays: stats.total_plays || 0,
                        total_minutes: Math.round(stats.total_plays * 3.5) || 0,
                        first_played: stats.first_played || null,
                        last_played: stats.last_played || null
                    });
                }

                // -- GENRES --
                if (req.method === 'GET' && url.pathname === '/api/everynoise-genres') {
                    const id = url.searchParams.get('id');
                    const name = url.searchParams.get('name');
                    if (!id || !name) return jsonResponse({ error: 'Missing params' }, 400);

                    const cached = db.query(`SELECT genres FROM artist_genres WHERE artist_name = ?`).get(name) as { genres: string } | undefined;
                    if (cached) return jsonResponse({ genres: JSON.parse(cached.genres) });

                    console.log(`[Playwright] Scraping Everynoise for: ${name}`);
                    const browser = await chromium.launch({ headless: true });
                    const page = await browser.newPage();
                    await page.goto(`https://everynoise.com/artist.cgi?id=${id}`, { waitUntil: 'domcontentloaded' });
                    const genres = await page.evaluate(() => Array.from(document.querySelectorAll('.genre')).map(n => n.textContent?.trim() || ''));
                    await browser.close();

                    if (genres.length > 0) db.run(`INSERT OR REPLACE INTO artist_genres (artist_name, genres) VALUES (?, ?)`, [name, JSON.stringify(genres)]);
                    return jsonResponse({ genres });
                }

                // -- HOURLY ACTIVITY --
                if (req.method === 'GET' && url.pathname === '/api/activity-hourly') {
                    const tz = url.searchParams.get('tz') || '+00:00';
                    const modifier = tz.startsWith('-') || tz.startsWith('+') ? `${tz} hours` : '+0 hours';

                    const activity = db.query(`
                        SELECT 
                            CAST(strftime('%H', played_at, $modifier) AS INTEGER) as hour,
                            COUNT(*) as count
                        FROM play_history
                        GROUP BY hour
                        ORDER BY hour ASC
                    `).all({ $modifier: modifier });
                    
                    // Fill in missing hours with 0
                    const fullActivity = Array.from({ length: 24 }, (_, i) => {
                        const existing = (activity as any[]).find(a => a.hour === i);
                        return { hour: i, count: existing ? existing.count : 0 };
                    });
                    
                    return jsonResponse(fullActivity);
                }

                // -- STOP ACTIVITY (Gaps > 7 mins) --
                if (req.method === 'GET' && url.pathname === '/api/activity-stops') {
                    const tz = url.searchParams.get('tz') || '+00:00';
                    const modifier = tz.startsWith('-') || tz.startsWith('+') ? `${tz} hours` : '+0 hours';

                    const stops = db.query(`
                        SELECT 
                            hour, 
                            COUNT(*) as count 
                        FROM (
                            SELECT 
                                CAST(strftime('%H', played_at, $modifier) AS INTEGER) as hour,
                                (julianday(played_at) - julianday(prev_played_at)) * 24 * 60 as gap_minutes
                            FROM (
                                SELECT 
                                    played_at,
                                    LAG(played_at) OVER (ORDER BY played_at) as prev_played_at
                                FROM play_history
                            )
                            WHERE prev_played_at IS NOT NULL
                        )
                        WHERE gap_minutes > 7
                        GROUP BY hour
                        ORDER BY hour ASC
                    `).all({ $modifier: modifier });

                    const fullStops = Array.from({ length: 24 }, (_, i) => {
                        const existing = (stops as any[]).find(s => s.hour === i);
                        return { hour: i, count: existing ? existing.count : 0 };
                    });
                    
                    return jsonResponse(fullStops);
                }

                // -- DAILY TIMELINE (Playing vs Stopped) --
                if (req.method === 'GET' && url.pathname === '/api/daily-timeline') {
                    const dateStr = url.searchParams.get('date');
                    const tz = url.searchParams.get('tz') || '+00:00';
                    const modifier = tz.startsWith('-') || tz.startsWith('+') ? `${tz} hours` : '+0 hours';

                    if (!dateStr) return new Response('Date parameter is required', { status: 400 });

                    const plays = db.query(`
                        SELECT played_at, track_name, artist_names 
                        FROM play_history 
                        WHERE date(played_at, $modifier) = date($date)
                        ORDER BY played_at ASC
                    `).all({ $date: dateStr, $modifier: modifier }) as { played_at: string, track_name: string, artist_names: string }[];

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
                        const trackInfo = { time: playTime, name: `${play.track_name} - ${play.artist_names}` };
                        
                        if (!currentSession) {
                            currentSession = { start: playTime, end: playTime + 3 * 60 * 1000, tracks: [trackInfo] };
                        } else {
                            const prevPlay = plays[index - 1];
                            const prevTime = new Date(prevPlay.played_at).getTime();
                            const gap = (playTime - prevTime) / 1000 / 60;

                            if (gap > 7) {
                                sessions.push(currentSession);
                                currentSession = { start: playTime, end: playTime + 3 * 60 * 1000, tracks: [trackInfo] };
                            } else {
                                currentSession.end = playTime + 3 * 60 * 1000;
                                currentSession.tracks.push(trackInfo);
                            }
                        }
                    });
                    if (currentSession) sessions.push(currentSession);

                    // dayStart should be the UTC timestamp of the start of that day in the user's timezone
                    // Using "YYYY-MM-DDTHH:mm:ssZ" format for direct UTC, but we need local 00:00
                    // If date is "2024-03-11" and tz is "-03", day started at "2024-03-11T03:00:00Z"
                    const tzNum = parseInt(tz);
                    const dayStart = new Date(`${dateStr}T00:00:00Z`).getTime() - (tzNum * 60 * 60 * 1000);

                    const timeline = Array.from({ length: 288 }, (_, i) => {
                        const intervalTime = dayStart + i * 5 * 60 * 1000;
                        const session = sessions.find(s => intervalTime >= s.start && intervalTime < s.end);
                        
                        let trackName = null;
                        if (session) {
                            // Find the track in this session that was playing closest to this interval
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
                        const insertPlay = db.query(`INSERT OR IGNORE INTO play_history (played_at, track_id, track_name, artist_names, album_image, popularity) VALUES ($played_at, $track_id, $track_name, $artist_names, $album_image, $popularity)`);
                        db.transaction(() => {
                            for (const item of play_history) {
                                try {
                                    insertPlay.run({ $played_at: item.played_at, $track_id: item.track_id, $track_name: item.track_name, $artist_names: item.artist_names, $album_image: item.album_image, $popularity: item.popularity });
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

                // -- PLAYLISTS (Tools) --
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

            } catch (err: any) {
                console.error(`[API Error] ${url.pathname}:`, err.message);
                const status = (err.message.includes('token') || err.message.includes('Authorization')) ? 401 : 500;
                return jsonResponse({ error: err.message }, status);
            }
        }

        // Let the adapter handle non-API requests (static files and SPA fallback)
        return new Response(null, { status: 404 });
    },
});

initDb();
console.log('Spoty Stats local registry server running at http://0.0.0.0:3005');
