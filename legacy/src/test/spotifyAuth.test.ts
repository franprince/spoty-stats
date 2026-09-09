import { describe, it, expect, vi } from 'vitest';
import { generateCodeVerifier, generateCodeChallenge } from '../lib/spotifyAuth';

describe('Spotify Auth Utilities', () => {
    it('generates a code verifier of correct length', () => {
        const verifier = generateCodeVerifier(128);
        expect(verifier).toHaveLength(128);
    });

    it('generates a consistent code challenge from a verifier', async () => {
        // Ensure crypto is mocked if setup.ts failed
        if (typeof window !== 'undefined' && (!window.crypto || !window.crypto.subtle)) {
            const crypto = await import('node:crypto');
            (window as any).crypto = {
                subtle: (crypto as any).webcrypto.subtle
            };
        }

        const verifier = 'test_verifier_string_that_is_long_enough_to_be_valid';
        const challenge1 = await generateCodeChallenge(verifier);
        const challenge2 = await generateCodeChallenge(verifier);

        expect(challenge1).toBe(challenge2);
        expect(challenge1).toMatch(/^[A-Za-z0-9_-]+$/);
    });

    it('getSpotifyAuthUrl requests the correct scopes', async () => {
        const clientId = 'test-client-id';
        
        // Mock window.location.origin
        const locationMock = { origin: 'http://localhost:3000' } as any;
        (window as any).location = locationMock;
        
        // Mock localStorage
        const localStorageMock = { setItem: vi.fn(), getItem: vi.fn() };
        vi.stubGlobal('localStorage', localStorageMock);

        const { getSpotifyAuthUrl } = await import('../lib/spotifyAuth');
        const redirectUrl = await getSpotifyAuthUrl(clientId);

        const url = new URL(redirectUrl);
        const scope = url.searchParams.get('scope');
        
        expect(scope).toContain('playlist-read-private');
        expect(scope).toContain('playlist-read-collaborative');
        expect(scope).toContain('playlist-modify-public');
        expect(scope).toContain('playlist-modify-private');
        
        expect(localStorageMock.setItem).toHaveBeenCalledWith('code_verifier', expect.any(String));

        // Cleanup
        vi.unstubAllGlobals();
    });
});
