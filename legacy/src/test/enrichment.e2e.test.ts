import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, ChildProcess } from 'node:child_process';
import { join } from 'node:path';

const SERVER_PATH = join(process.cwd(), 'src/server/index.ts');
const PORT = 3013;
const INTERNAL_SECRET = 'enrich-test-secret';

describe('Metadata Enrichment E2E', () => {
    let serverProcess: ChildProcess;

    beforeAll(async () => {
        const dbPath = join(process.cwd(), 'data/test-enrichment.db');
        serverProcess = spawn('bun', [SERVER_PATH], {
            env: { 
                ...process.env, 
                INTERNAL_SECRET, 
                PORT: PORT.toString(), 
                NODE_ENV: 'development',
                DB_PATH: dbPath
            }
        });

        // Wait for server to be ready
        let ready = false;
        for (let i = 0; i < 20; i++) {
            try {
                const res = await fetch(`http://localhost:${PORT}/api/stats/summary`);
                if (res.status === 401 || res.ok) {
                    ready = true;
                    break;
                }
            } catch (e) {
                // ignore
            }
            await new Promise(resolve => setTimeout(resolve, 500));
        }
        if (!ready) {
            serverProcess.kill();
            throw new Error('Server failed to start on port ' + PORT);
        }
    });

    afterAll(() => {
        if (serverProcess) serverProcess.kill();
        const { unlinkSync, existsSync } = require('node:fs');
        const dbPath = join(process.cwd(), 'data/test-enrichment.db');
        if (existsSync(dbPath)) unlinkSync(dbPath);
    });

    it('should trigger enrichment in background when calling /api/stats/top-items', async () => {
        // 1. Seed DB with a track missing album_image
        // Use /api/import to seed data
        const mockData = {
            play_history: [
                {
                    played_at: new Date().toISOString(),
                    track_id: 'track1',
                    track_name: 'Test Track',
                    artist_names: 'Test Artist',
                    artist_ids: 'artist1',
                    album_name: 'Test Album',
                    album_id: 'album1',
                    album_image: null,
                    popularity: 50,
                    duration_ms: 180000
                }
            ],
            tracks: [
                {
                    id: 'track1',
                    name: 'Test Track',
                    artist_names: 'Test Artist',
                    artist_ids: 'artist1',
                    album_name: 'Test Album',
                    album_id: 'album1',
                    album_image: null,
                    popularity: 50,
                    duration_ms: 180000,
                    release_date: '2023-01-01',
                    track_number: 1,
                    disc_number: 1,
                    explicit: 0,
                    is_local: 0,
                    uri: 'spotify:track:track1'
                }
            ]
        };

        const importRes = await fetch(`http://localhost:${PORT}/api/import`, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'X-Internal-Secret': INTERNAL_SECRET
            },
            body: JSON.stringify(mockData)
        });
        expect(importRes.ok).toBe(true);

        // 2. Clear cache to ensure calculation
        await fetch(`http://localhost:${PORT}/api/stats/refresh`, {
            method: 'POST',
            headers: { 'X-Internal-Secret': INTERNAL_SECRET }
        });

        // 3. Call top-items with a mock token (to trigger enrichment)
        const startTime = Date.now();
        const res = await fetch(`http://localhost:${PORT}/api/stats/top-items?type=tracks`, {
            headers: { 'Authorization': 'Bearer mock-token' }
        });
        const duration = Date.now() - startTime;
        
        expect(res.ok).toBe(true);
        const data = await res.json();
        expect(data.items).toHaveLength(1);
        expect(data.items[0].album.images).toHaveLength(0); // Should still be empty in the response
        
        // Response should be fast (not waiting for sequential enrichment)
        // Since we are mocking the token and the Spotify API calls will likely fail/be slow
        // if they were sequential, here they are triggered but NOT awaited.
        expect(duration).toBeLessThan(500); // Response should be prompt
    });
});
