const TOKEN_CACHE = new Map<string, { user: any, expires: number }>();
const CACHE_TTL = 60 * 60 * 1000; // 1 hour

export async function verifySpotifyToken(req: Request) {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        throw new Error('Missing or invalid Authorization header');
    }

    const token = authHeader.split(' ')[1];

    // 1. Check Memory Cache (1 hour)
    const cached = TOKEN_CACHE.get(token);
    if (cached && cached.expires > Date.now()) {
        return cached.user;
    }

    // 2. Check DB Cache (24 hours) - User requirement: "check for remote changes once a day top"
    const freshLocal = getFreshLocalUser();
    if (freshLocal) {
        // Cache in memory for performance
        TOKEN_CACHE.set(token, {
            user: freshLocal,
            expires: Date.now() + CACHE_TTL
        });
        return freshLocal;
    }

    try {
        // Verify with Spotify
        const res = await fetch('https://api.spotify.com/v1/me', {
            headers: { Authorization: `Bearer ${token}` },
            signal: AbortSignal.timeout(5000) // 5s timeout
        });

        if (!res.ok) {
            // IF 401, token is definitely invalid -> Throw to force logout
            if (res.status === 401) {
                console.warn('[AUTH] Spotify token rejected (401).');
                throw new Error('Invalid or expired Spotify token');
            }

            // IF 429 or 5xx, Spotify is struggling -> Try fallback
            if (res.status === 429 || res.status >= 500) {
                console.warn(`[AUTH] Spotify API returned ${res.status}. Attempting fallback...`);
                const fallback = findLocalUser(token);
                if (fallback) return fallback;
            }
            
            throw new Error(`Spotify API error: ${res.status}`);
        }

        const user = await res.json();
        
        // Cache result in memory and DB
        TOKEN_CACHE.set(token, {
            user,
            expires: Date.now() + CACHE_TTL
        });

        saveUserToDb(user);

        return user;
    } catch (err: any) {
        // Network errors (DNS, Timeout, etc.) -> Try fallback
        console.warn('[AUTH] Network error or timeout during verification. Attempting fallback...', err.message);
        const fallback = findLocalUser(token);
        if (fallback) return fallback;
        
        throw err;
    }
}

function findLocalUser(token: string) {
    // 1. Try Memory Cache
    const cached = TOKEN_CACHE.get(token);
    if (cached) return cached.user;

    // 2. Try DB
    return getLocalUserFromDb(false);
}

function getFreshLocalUser() {
    return getLocalUserFromDb(true);
}

function getLocalUserFromDb(mustBeFresh: boolean) {
    try {
        const { db } = require('./db');
        // Check if user was updated in the last 24 hours (86400 seconds)
        const sql = mustBeFresh 
            ? "SELECT raw_json FROM users WHERE (strftime('%s', 'now') - strftime('%s', updated_at)) < 86400 LIMIT 1"
            : "SELECT raw_json FROM users LIMIT 1";
            
        const userRow = db.query(sql).get() as { raw_json: string } | null;
        if (userRow) {
            if (!mustBeFresh) console.log('[AUTH] Fallback to primary user from database.');
            return JSON.parse(userRow.raw_json);
        }
    } catch (e) {
        console.error('[AUTH] Failed to fetch from users table:', e);
    }
    return null;
}

function saveUserToDb(user: any) {
    try {
        const { db } = require('./db');
        db.query(`
            INSERT OR REPLACE INTO users (id, display_name, email, image, product, country, raw_json)
            VALUES ($id, $display_name, $email, $image, $product, $country, $raw_json)
        `).run({
            $id: user.id,
            $display_name: user.display_name,
            $email: user.email,
            $image: user.images?.[0]?.url || null,
            $product: user.product,
            $country: user.country,
            $raw_json: JSON.stringify(user)
        });
    } catch (e) {
        console.error('[AUTH] Failed to save user to DB:', e);
    }
}
