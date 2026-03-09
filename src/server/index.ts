import { coolifyServe } from 'coolify-adapter';
import { chromium } from 'playwright';
import { initDb, db } from './db';
import { syncRecentActivity } from './sync';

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

        if (req.method === 'POST' && url.pathname === '/api/sync') {
            try {
                const body = await req.json();
                const token = body.token;
                if (!token) {
                    return new Response(JSON.stringify({ error: 'Missing token' }), { status: 400, headers: CORS_HEADERS });
                }

                // Kick off the sync in the background so we don't block the request response
                syncRecentActivity(token).catch(e => console.error('Initial sync failed:', e));

                // Clear any existing hourly job
                if (syncInterval) clearInterval(syncInterval);

                // Schedule job to run every hour
                syncInterval = setInterval(() => {
                    console.log('[CRON] Running hourly background sync...');
                    syncRecentActivity(token).catch(e => console.error('Hourly sync failed:', e));
                }, 60 * 60 * 1000);

                return new Response(JSON.stringify({ message: 'Hourly sync started...' }), {
                    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
                });

            } catch (e) {
                return new Response(JSON.stringify({ error: 'Invalid payload' }), { status: 400, headers: CORS_HEADERS });
            }
        }

        if (req.method === 'GET' && url.pathname === '/api/stats') {
            try {
                // Return exactly how many times each track was played, sorted descending
                const stats = db.query(`
                    SELECT track_id, track_name, artist_names, album_image, COUNT(*) as play_count, popularity
                    FROM play_history
                    GROUP BY track_id
                    ORDER BY play_count DESC
                    LIMIT 100
                `).all();

                const totalPlays = db.query(`SELECT COUNT(*) as exact_count FROM play_history`).get() as { exact_count: number };

                return new Response(JSON.stringify({
                    total_plays: totalPlays.exact_count,
                    tracks: stats
                }), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
            } catch (e) {
                return new Response(JSON.stringify({ error: 'Failed to fetch stats' }), { status: 500, headers: CORS_HEADERS });
            }
        }

        if (req.method === 'GET' && url.pathname === '/api/history') {
            try {
                const limit = parseInt(url.searchParams.get('limit') || '100');
                const fromDate = url.searchParams.get('from');
                const toDate = url.searchParams.get('to');

                let query = `
                    SELECT played_at, track_id, track_name, artist_names, album_image, popularity
                    FROM play_history
                    WHERE 1=1
                `;

                const params: any = { $limit: limit };

                if (fromDate) {
                    query += ` AND played_at >= $from`;
                    params.$from = fromDate;
                }
                if (toDate) {
                    query += ` AND played_at <= $to`;
                    params.$to = toDate;
                }

                query += ` ORDER BY played_at DESC LIMIT $limit`;

                const history = db.query(query).all(params);

                return new Response(JSON.stringify(history), {
                    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
                });
            } catch (e) {
                return new Response(JSON.stringify({ error: 'Failed to fetch history' }), { status: 500, headers: CORS_HEADERS });
            }
        }

        if (req.method === 'GET' && url.pathname === '/api/artist-stats') {
            const name = url.searchParams.get('name');
            if (!name) return new Response(JSON.stringify({ error: 'Missing name param' }), { status: 400, headers: CORS_HEADERS });

            try {
                // Approximate 3.5 minutes per song (since duration isn't cached during history fetch)
                const stats = db.query(`
                    SELECT 
                        COUNT(*) as total_plays,
                        MIN(played_at) as first_played,
                        MAX(played_at) as last_played
                    FROM play_history
                    WHERE artist_names LIKE $name
                `).get({ $name: `%${name}%` }) as any;

                const total_minutes = Math.round((stats.total_plays * 3.5));

                return new Response(JSON.stringify({
                    total_plays: stats.total_plays || 0,
                    total_minutes: total_minutes || 0,
                    first_played: stats.first_played || null,
                    last_played: stats.last_played || null
                }), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
            } catch (e) {
                return new Response(JSON.stringify({ error: 'Failed to fetch artist stats' }), { status: 500, headers: CORS_HEADERS });
            }
        }

        if (req.method === 'GET' && url.pathname === '/api/everynoise-genres') {
            const id = url.searchParams.get('id');
            const name = url.searchParams.get('name');

            if (!id || !name) {
                return new Response(JSON.stringify({ error: 'Missing id or name parameter' }), { status: 400, headers: CORS_HEADERS });
            }

            try {
                // 1. Check local DB cache first
                const cached = db.query(`SELECT genres FROM artist_genres WHERE artist_name = ?`).get(name) as { genres: string } | undefined;
                if (cached) {
                    return new Response(JSON.stringify({ genres: JSON.parse(cached.genres) }), {
                        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
                    });
                }

                // 2. Not cached: Scrape with Playwright Headless Browser
                console.log(`[Playwright] Spawning headless Chromium for: ${name} (${id})`);

                const browser = await chromium.launch({ headless: true });
                const page = await browser.newPage();

                // Navigate to Everynoise artist page
                await page.goto(`https://everynoise.com/artist.cgi?id=${id}`, { waitUntil: 'domcontentloaded' });

                // Extract genres
                const genres = await page.evaluate(() => {
                    const genreNodes = document.querySelectorAll('.genre');
                    return Array.from(genreNodes).map(n => n.textContent?.trim() || '');
                });

                await browser.close();
                console.log(`[Playwright] Found ${genres.length} genres for ${name}`);

                // 3. Cache the valid response
                if (genres.length > 0) {
                    db.run(`INSERT OR REPLACE INTO artist_genres (artist_name, genres) VALUES (?, ?)`, [name, JSON.stringify(genres)]);
                }

                return new Response(JSON.stringify({ genres }), {
                    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
                });

            } catch (error) {
                console.error('[Playwright Error]:', error);
                return new Response(JSON.stringify({ error: 'Failed to scrape everynoise' }), { status: 500, headers: CORS_HEADERS });
            }
        }

        return new Response('Not Found', { status: 404, headers: CORS_HEADERS });
    },
});

initDb();
console.log('Spoty Stats local registry server running at http://0.0.0.0:3005');
