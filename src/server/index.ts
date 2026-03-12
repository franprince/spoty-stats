import { coolifyServe } from '../../modules/coolify-adapter';
import { join } from 'node:path';
import { initDb, db } from './db';
import { syncRecentActivity } from './sync';
import { verifySpotifyToken } from './auth';

// initDb will be called after coolifyServe to ensure DB_PATH is set

let syncInterval: ReturnType<typeof setInterval> | null = null;
let isSyncing = false;

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const SSR_CACHE = new Map<string, { html: string, expires: number }>();
const REVALIDATE_TIME = 5 * 60 * 1000; // 5 minutes

// Initialize DB BEFORE starting the server
initDb();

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
                    SELECT artist_names as name, album_image, CAST(COUNT(*) AS INTEGER) as play_count
                    FROM play_history
                    GROUP BY artist_names
                    ORDER BY play_count DESC
                    LIMIT $limit
                `).all({ $limit: limit });
                return jsonResponse(artists.map((a: any) => ({ ...a, play_count: Number(a.play_count) })));
            }

            if (type === 'albums') {
                const albums = db.query(`
                    SELECT track_name || ' - ' || artist_names as name, album_image, CAST(COUNT(*) AS INTEGER) as play_count
                    FROM play_history
                    GROUP BY track_name, artist_names
                    ORDER BY play_count DESC
                    LIMIT $limit
                `).all({ $limit: limit });
                return jsonResponse(albums.map((a: any) => ({ ...a, play_count: Number(a.play_count) })));
            }

            const tracks = db.query(`
                SELECT track_name as name, artist_names, album_image, CAST(COUNT(*) AS INTEGER) as play_count
                FROM play_history
                GROUP BY track_id
                ORDER BY play_count DESC
                LIMIT $limit
            `).all({ $limit: limit });
            return jsonResponse(tracks.map((t: any) => ({ ...t, play_count: Number(t.play_count) })));
        }

        // -- TIME ANALYSIS --
        if (req.method === 'GET' && url.pathname === '/api/stats/time-analysis') {
            const tz = url.searchParams.get('tz') || '+00:00';
            const modifier = tz.includes(':') ? tz : `${tz} hours`;

            // Calculate number of weeks for averaging
            const range = db.query(`SELECT MIN(played_at) as first, MAX(played_at) as last FROM play_history`).get() as any;
            let weekCount = 1;
            if (range.first && range.last) {
                const firstDate = new Date(range.first.replace(' ', 'T'));
                const lastDate = new Date(range.last.replace(' ', 'T'));
                const diffMs = lastDate.getTime() - firstDate.getTime();
                weekCount = Math.max(1, Math.ceil(diffMs / (7 * 24 * 60 * 60 * 1000)));
                console.log(`[STATS] weekly-pulse: first=${range.first}, last=${range.last}, diffWeeks=${(diffMs / (7 * 24 * 60 * 60 * 1000)).toFixed(2)}, weekCount=${weekCount}`);
            }

            const weekday = db.query(`
                SELECT 
                    CAST(strftime('%w', played_at, $modifier) AS INTEGER) as day,
                    CAST(COUNT(*) AS INTEGER) as count
                FROM play_history
                GROUP BY day
                ORDER BY day ASC
            `).all({ $modifier: modifier });

            const monthly = db.query(`
                SELECT 
                    strftime('%Y-%m', played_at, $modifier) as month,
                    CAST(COUNT(*) AS INTEGER) as count
                FROM play_history
                GROUP BY month
                ORDER BY month ASC
            `).all({ $modifier: modifier });

            return jsonResponse({
                weekday: weekday.map((d: any) => ({ ...d, count: Number((Number(d.count) / weekCount).toFixed(1)) })),
                monthly: monthly.map((m: any) => ({ ...m, count: Number(m.count) }))
            });
        }

        // -- GENRE ANALYSIS --
        if (req.method === 'GET' && url.pathname === '/api/stats/genres') {
            const genres = db.query(`
                SELECT genres 
                FROM artist_genres
                JOIN (
                    SELECT artist_names FROM play_history
                ) ph ON ph.artist_names = artist_genres.artist_name
            `).all() as { genres: string }[];

            const genreCounts: Record<string, number> = {};
            genres.forEach(row => {
                row.genres.split(',').forEach(g => {
                    const genre = g.trim();
                    if (genre) genreCounts[genre] = (genreCounts[genre] || 0) + 1;
                });
            });

            const sortedGenres = Object.entries(genreCounts)
                .map(([name, count]) => ({ name, count }))
                .sort((a, b) => b.count - a.count)
                .slice(0, 20);

            return jsonResponse(sortedGenres);
        }

        // -- DIVERSITY INDEX --
        if (req.method === 'GET' && url.pathname === '/api/stats/diversity') {
            const stats = db.query(`
                SELECT 
                    CAST(COUNT(*) AS INTEGER) as total_plays,
                    CAST(COUNT(DISTINCT artist_names) AS INTEGER) as unique_artists,
                    CAST(COUNT(DISTINCT track_id) AS INTEGER) as unique_tracks
                FROM play_history
            `).get() as any;

            const totalPlays = Number(stats.total_plays || 0);
            const uniqueArtists = Number(stats.unique_artists || 0);
            
            // Diversity Score (0-100): unique artists / sqrt(total plays) as a baseline proxy
            // High score = exploring many artists relative to volume
            const artistDiversity = totalPlays > 0 ? (uniqueArtists / totalPlays) * 100 : 0;
            
            let level = "Listener";
            if (artistDiversity > 40) level = "Explorer";
            if (artistDiversity > 60) level = "Sonic Nomad";
            if (artistDiversity > 80) level = "Musicologist";

            return jsonResponse({
                total_plays: totalPlays,
                unique_artists: uniqueArtists,
                unique_tracks: Number(stats.unique_tracks || 0),
                diversity_score: Math.min(100, Math.round(artistDiversity * 2)), // Weighted for feedback
                level
            });
        }

        // -- DISCOVERIES --
        if (req.method === 'GET' && url.pathname === '/api/stats/discoveries') {
            const discoveries = db.query(`
                SELECT 
                    track_name, 
                    artist_names, 
                    album_image, 
                    MIN(played_at) as first_heard,
                    COUNT(*) as total_plays
                FROM play_history
                GROUP BY track_id
                ORDER BY first_heard ASC
            `).all();

            return jsonResponse(discoveries.map((d: any) => ({
                ...d,
                total_plays: Number(d.total_plays)
            })));
        }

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
                SELECT 
                    CAST(COUNT(*) AS INTEGER) as total_plays, 
                    CAST(SUM(duration_ms) AS INTEGER) as total_ms,
                    MIN(played_at) as first_played, 
                    MAX(played_at) as last_played
                FROM play_history WHERE artist_names LIKE $name
            `).get({ $name: `%${name}%` }) as any;

            const topTracks = db.query(`
                SELECT track_id, track_name, album_image, CAST(COUNT(*) AS INTEGER) as play_count
                FROM play_history 
                WHERE artist_names LIKE $name
                GROUP BY track_name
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

            // -- SPOTIFY PROXY --
            if (url.pathname.startsWith('/api/spotify/')) {
                try {
                    const spotifyPath = url.pathname.replace('/api/spotify/', '');
                    const spotifyUrl = `https://api.spotify.com/v1/${spotifyPath}${url.search}`;
                    
                    const authHeader = req.headers.get('Authorization');
                    if (!authHeader) {
                        return jsonResponse({ error: 'Unauthorized' }, 401);
                    }

                    console.log(`[PROXY] Spotify: ${spotifyUrl}`);
                    
                    const spotifyRes = await fetch(spotifyUrl, {
                        method: req.method,
                        headers: {
                            'Authorization': authHeader,
                            'Content-Type': 'application/json'
                        },
                        body: req.method !== 'GET' && req.method !== 'HEAD' ? await req.text() : undefined
                    });

                    const data = await spotifyRes.text();
                    return new Response(data, {
                        status: spotifyRes.status,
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
