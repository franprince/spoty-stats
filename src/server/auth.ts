const TOKEN_CACHE = new Map<string, { user: any, expires: number }>();
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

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

    // Verify with Spotify
    const res = await fetch('https://api.spotify.com/v1/me', {
        headers: { Authorization: `Bearer ${token}` }
    });

    if (!res.ok) {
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
}
