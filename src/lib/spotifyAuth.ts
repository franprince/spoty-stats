/**
 * Spotify PKCE Authentication Utilities
 */

export const generateCodeVerifier = (length: number) => {
    let text = '';
    const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

    for (let i = 0; i < length; i++) {
        text += possible.charAt(Math.floor(Math.random() * possible.length));
    }
    return text;
};

export const generateCodeChallenge = async (codeVerifier: string) => {
    const data = new TextEncoder().encode(codeVerifier);
    const digest = await window.crypto.subtle.digest('SHA-256', data);
    return btoa(String.fromCharCode.apply(null, [...new Uint8Array(digest)]))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
};

export const getSpotifyAuthUrl = async (clientId: string) => {
    const verifier = generateCodeVerifier(128);
    const challenge = await generateCodeChallenge(verifier);

    localStorage.setItem('code_verifier', verifier);

    const params = new URLSearchParams();
    params.append('client_id', clientId);
    params.append('response_type', 'code');
    params.append('redirect_uri', window.location.origin);
    params.append('scope', 'user-read-private user-read-email user-top-read user-read-recently-played playlist-modify-public playlist-modify-private playlist-read-private playlist-read-collaborative');
    params.append('code_challenge_method', 'S256');
    params.append('code_challenge', challenge);

    return `https://accounts.spotify.com/authorize?${params.toString()}`;
};

export const redirectToSpotifyAuth = async (clientId: string) => {
    document.location = await getSpotifyAuthUrl(clientId) as unknown as string;
};

export const getAccessToken = async (clientId: string, code: string) => {
    const verifier = localStorage.getItem('code_verifier');

    const params = new URLSearchParams();
    params.append('client_id', clientId);
    params.append('grant_type', 'authorization_code');
    params.append('code', code);
    params.append('redirect_uri', window.location.origin);
    params.append('code_verifier', verifier!);

    const result = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params,
    });

    if (!result.ok) {
        const errorData = await result.json();
        throw new Error(errorData.error_description || 'Failed to get access token');
    }

    return result.json();
};

export const refreshAccessToken = async (clientId: string, refreshToken: string) => {
    const params = new URLSearchParams();
    params.append('client_id', clientId);
    params.append('grant_type', 'refresh_token');
    params.append('refresh_token', refreshToken);

    const result = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params,
    });

    if (!result.ok) {
        const errorData = await result.json();
        throw new Error(errorData.error_description || 'Failed to refresh access token');
    }

    return result.json();
};
