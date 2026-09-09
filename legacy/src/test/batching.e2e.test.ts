import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { createServer, Server } from 'node:http';

const SERVER_PATH = join(process.cwd(), 'src/server/index.ts');
const PORT = 3025;
const MOCK_SPOTIFY_PORT = 3026;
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
            
            // Mock Playlist Creation
            if ((url.pathname.startsWith('/v1/users/') || url.pathname === '/v1/me/playlists') && url.pathname.endsWith('/playlists') && req.method === 'POST') {
                res.writeHead(201, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ id: 'tmp_playlist_123', name: 'temp' }));
                return;
            }

            // Mock Playlist Population
            if (url.pathname === '/v1/playlists/tmp_playlist_123/tracks' && req.method === 'POST') {
                res.writeHead(201, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ snapshot_id: 'snap1' }));
                return;
            }

            // Mock Playlist Extraction
            if (url.pathname === '/v1/playlists/tmp_playlist_123/tracks' && req.method === 'GET') {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    items: [
                        {
                            track: {
                                id: 't-playlist-1',
                                name: 'Playlist Track 1',
                                uri: 'spotify:track:p1',
                                duration_ms: 1000,
                                popularity: 80,
                                track_number: 1,
                                disc_number: 1,
                                explicit: false,
                                is_local: false,
                                album: { id: 'alb1', name: 'Alb 1', images: [{ url: 'http://alb1.jpg' }], release_date: '2024' },
                                artists: [{ id: 'art1', name: 'Art 1' }]
                            }
                        }
                    ]
                }));
                return;
            }

            // Mock Playlist Deletion (Unfollow)
            if (url.pathname === '/v1/playlists/tmp_playlist_123/followers' && req.method === 'DELETE') {
                res.writeHead(200);
                res.end();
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
                album_name: `Al${i}`, album_id: `al${i}`, album_image: null, popularity: 50, duration_ms: 100
            })),
            tracks: [1, 2, 3].map(i => ({
                id: `t${i}`, name: `T${i}`, artist_names: 'A', artist_ids: 'a',
                album_name: `Al${i}`, album_id: `al${i}`, album_image: null, popularity: 50, duration_ms: 100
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
    }, 30000);

    it('should enrich tracks using the playlist strategy', async () => {
        // 1. Seed a track with a URI but no image
        const mockData = {
            play_history: [
                {
                    played_at: new Date().toISOString(),
                    track_id: 't-playlist-1', track_name: 'P1', artist_names: 'A1', artist_ids: 'art1',
                    album_name: 'Alb 1', album_id: 'alb1', album_image: null, popularity: 50, duration_ms: 100
                }
            ],
            tracks: [
                {
                    id: 't-playlist-1', name: 'P1', artist_names: 'A1', artist_ids: 'art1',
                    album_name: 'Alb 1', album_id: 'alb1', album_image: null, popularity: 50, duration_ms: 100,
                    release_date: '2023', track_number: 1, disc_number: 1, explicit: 0, is_local: 0,
                    uri: 'spotify:track:p1'
                }
            ],
            // Add user record for playlist strategy
            users: [{ id: 'user123', display_name: 'Test user', email: 't@t.com', raw_json: '{}' }]
        };

        const importRes = await fetch(`http://127.0.0.1:${PORT}/api/import`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Internal-Secret': INTERNAL_SECRET },
            body: JSON.stringify(mockData)
        });
        expect(importRes.ok).toBe(true);
        const importData = await importRes.json();
        console.log('[IMPORT DATA 2]', JSON.stringify(importData));

        // 2. Trigger enrichment
        await fetch(`http://127.0.0.1:${PORT}/api/stats/enrich-metadata`, {
            method: 'POST',
            headers: { 'Authorization': 'Bearer mock-token' }
        });

        // 3. Wait for enrichment
        let enriched = false;
        for (let i = 0; i < 10; i++) {
            const res = await fetch(`http://127.0.0.1:${PORT}/api/stats/top-items?type=tracks`, {
                headers: { 'Authorization': 'Bearer mock-token' }
            });
            const data = await res.json();
            const track = data.items.find((t: any) => t.id === 't-playlist-1');
            if (track && track.album.images && track.album.images.length > 0) {
                enriched = true;
                expect(track.album.images[0].url).toBe('http://alb1.jpg');
                expect(track.popularity).toBe(80); // From playlist mock
                break;
            }
            await new Promise(r => setTimeout(r, 1000));
        }
        
        expect(enriched).toBe(true);
    }, 50000); 
});
