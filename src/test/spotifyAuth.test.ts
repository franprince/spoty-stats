import { describe, it, expect } from 'vitest';
import { generateCodeVerifier, generateCodeChallenge } from '../lib/spotifyAuth';

describe('Spotify Auth Utilities', () => {
    it('generates a code verifier of correct length', () => {
        const verifier = generateCodeVerifier(128);
        expect(verifier).toHaveLength(128);
    });

    it('generates a consistent code challenge from a verifier', async () => {
        const verifier = 'test_verifier_string_that_is_long_enough_to_be_valid';
        const challenge1 = await generateCodeChallenge(verifier);
        const challenge2 = await generateCodeChallenge(verifier);

        expect(challenge1).toBe(challenge2);
        // Standard PKCE challenge format check (base64url)
        expect(challenge1).toMatch(/^[A-Za-z0-9_-]+$/);
    });
});
