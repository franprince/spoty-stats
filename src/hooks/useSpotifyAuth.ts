import { useState, useEffect } from 'react';
import { redirectToSpotifyAuth, getAccessToken, refreshAccessToken } from '../lib/spotifyAuth';

const CLIENT_ID = import.meta.env.VITE_SPOTIFY_CLIENT_ID!;

export const useSpotifyAuth = () => {
    const [token, setToken] = useState<string | null>(localStorage.getItem('spotify_access_token'));
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const code = params.get('code');

        if (code && !token) {
            handleCallback(code);
        } else if (token && isTokenExpired()) {
            handleRefresh();
        }
    }, [token]);

    const handleRefresh = async () => {
        const refreshToken = localStorage.getItem('spotify_refresh_token');
        if (!refreshToken) {
            logout();
            return;
        }

        try {
            const { access_token, refresh_token, expires_in } = await refreshAccessToken(CLIENT_ID, refreshToken);
            saveTokens(access_token, refresh_token, expires_in);
        } catch (err) {
            console.error('Failed to refresh token:', err);
            logout();
        }
    };

    const saveTokens = (access_token: string, refresh_token: string, expires_in: number) => {
        const expiresAt = Date.now() + expires_in * 1000;
        localStorage.setItem('spotify_access_token', access_token);
        localStorage.setItem('spotify_refresh_token', refresh_token);
        localStorage.setItem('spotify_expires_at', expiresAt.toString());
        setToken(access_token);
    };

    const handleCallback = async (code: string) => {
        setLoading(true);
        try {
            const { access_token, refresh_token, expires_in } = await getAccessToken(CLIENT_ID, code);
            saveTokens(access_token, refresh_token, expires_in);
            // Clean up URL
            window.history.replaceState({}, document.title, '/');
        } catch (err) {
            console.error('Failed to get access token:', err);
            setError('Failed to authenticate with Spotify');
        } finally {
            setLoading(false);
        }
    };

    const login = () => {
        redirectToSpotifyAuth(CLIENT_ID);
    };

    const logout = () => {
        localStorage.removeItem('spotify_access_token');
        localStorage.removeItem('spotify_refresh_token');
        localStorage.removeItem('spotify_expires_at');
        setToken(null);
    };

    const isTokenExpired = () => {
        const expiresAt = localStorage.getItem('spotify_expires_at');
        if (!expiresAt) return true;
        return Date.now() > parseInt(expiresAt);
    };

    return { token, loading, error, login, logout, isTokenExpired };
};
