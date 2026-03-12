const TOKEN_CACHE = new Map<string, { user: any, expires: number }>();
const CACHE_TTL = 60 * 60 * 1000; // 1 hour

export async function verifySpotifyToken(req: Request) {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        throw new Error('Missing or invalid Authorization header');
    }

    const token = authHeader.split(' ')[1];

    // Check cache
    const cached = TOKEN_CACHE.get(token);
    if (cached && cached.expires > Date.now()) {
        return cached.user;
    }

    try {
        // Verify with Spotify
        const res = await fetch('https://api.spotify.com/v1/me', {
            headers: { Authorization: `Bearer ${token}` }
        });

        if (!res.ok) {
            if (res.status === 429 && cached) {
                console.warn('[AUTH] Spotify 429. Returning stale cached user.');
                return cached.user;
            }
            if (res.status === 401) throw new Error('Invalid or expired Spotify token');
            throw new Error(`Spotify API error: ${res.status}`);
        }

        const user = await res.json();
        
        // Cache result
        TOKEN_CACHE.set(token, {
            user,
            expires: Date.now() + CACHE_TTL
        });

        return user;
    } catch (err: any) {
        if (cached) {
            console.warn('[AUTH] Error verifying token. Returning stale cached user:', err.message);
            return cached.user;
        }
        throw err;
    }
}
