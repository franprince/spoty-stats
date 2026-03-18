import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { createServer, Server } from 'node:http';

const SERVER_PATH = join(process.cwd(), 'src/server/index.ts');
const PORT = 3015;
const MOCK_SPOTIFY_PORT = 3016;
const INTERNAL_SECRET = 'batch-test-secret';

describe('Enrichment Batching E2E', () => {
    let serverProcess: ChildProcess;
    let mockSpotify: Server;
    let callCount = 0;
    let requestedIds: string[] = [];

    beforeAll(async () => {
        // 1. Setup Mock Spotify Server
        mockSpotify = createServer((req, res) => {
            const url = new URL(req.url || '', `http://localhost:${MOCK_SPOTIFY_PORT}`);
            if (url.pathname === '/v1/tracks') {
                callCount++;
                const ids = url.searchParams.get('ids')?.split(',') || [];
                requestedIds.push(...ids);
                
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    tracks: ids.map(id => ({
                        id,
                        name: `Track ${id}`,
                        album: { id: 'album1', name: 'Album 1', images: [{ url: 'http://image.url' }] },
                        artists: [{ id: 'artist1', name: 'Artist 1' }]
                    }))
                }));
                return;
            }
            res.writeHead(404);
            res.end();
        }).listen(MOCK_SPOTIFY_PORT);

        // 2. Start App Server
        const dbPath = join(process.cwd(), 'data/test-batching.db');
        serverProcess = spawn('bun', [SERVER_PATH], {
            env: { 
                ...process.env, 
                INTERNAL_SECRET, 
                PORT: PORT.toString(), 
                NODE_ENV: 'development',
                DB_PATH: dbPath,
                SPOTIFY_API_URL: `http://localhost:${MOCK_SPOTIFY_PORT}/v1`
            }
        });

        // Wait for server
        let ready = false;
        for (let i = 0; i < 20; i++) {
            try {
                const res = await fetch(`http://localhost:${PORT}/api/stats/summary`);
                if (res.status === 401 || res.ok) { ready = true; break; }
            } catch (e) {}
            await new Promise(r => setTimeout(r, 500));
        }
        if (!ready) throw new Error('Server fail');
    });

    afterAll(() => {
        if (serverProcess) serverProcess.kill();
        if (mockSpotify) mockSpotify.close();
        const { unlinkSync, existsSync } = require('node:fs');
        const dbPath = join(process.cwd(), 'data/test-batching.db');
        if (existsSync(dbPath)) unlinkSync(dbPath);
    });

    it('should batch multiple track enrichment calls into one', async () => {
        // 1. Seed 3 missing tracks
        const mockData = {
            play_history: [1, 2, 3].map(i => ({
                played_at: new Date(Date.now() - i * 1000).toISOString(),
                track_id: `t${i}`, track_name: `T${i}`, artist_names: 'A', artist_ids: 'a',
                album_name: 'Al', album_id: 'al', album_image: null, popularity: 50, duration_ms: 100
            })),
            tracks: [1, 2, 3].map(i => ({
                id: `t${i}`, name: `T${i}`, artist_names: 'A', artist_ids: 'a',
                album_name: 'Al', album_id: 'al', album_image: null, popularity: 50, duration_ms: 100
            }))
        };

        const importRes = await fetch(`http://localhost:${PORT}/api/import`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Internal-Secret': INTERNAL_SECRET },
            body: JSON.stringify(mockData)
        });
        expect(importRes.ok).toBe(true);

        // 2. Trigger enrichment
        callCount = 0;
        requestedIds = [];
        await fetch(`http://localhost:${PORT}/api/stats/enrich-metadata`, {
            method: 'POST',
            headers: { 'Authorization': 'Bearer mock-token' }
        });

        // 3. Wait for background enrichment to finish (polling)
        let finished = false;
        for (let i = 0; i < 15; i++) {
            const res = await fetch(`http://localhost:${PORT}/api/stats/top-items?type=tracks`, {
                headers: { 'Authorization': 'Bearer mock-token' }
            });
            const data = await res.json();
            // Check if all items have images now
            if (data.items.length === 3 && data.items.every((t: any) => t.album.images && t.album.images.length > 0)) {
                finished = true;
                break;
            }
            await new Promise(r => setTimeout(r, 1000));
        }

        expect(finished).toBe(true);
        expect(callCount).toBe(1); // THIS PROVES BATCHING IS WORKING!
        expect(requestedIds).toContain('t1');
        expect(requestedIds).toContain('t2');
        expect(requestedIds).toContain('t3');
    });
});
