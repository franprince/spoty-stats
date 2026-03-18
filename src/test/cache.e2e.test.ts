import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { createServer, Server } from 'node:http';

const SERVER_PATH = join(process.cwd(), 'src/server/index.ts');
const PORT = 3017;
const MOCK_SPOTIFY_PORT = 3018;
const INTERNAL_SECRET = 'cache-test-secret';

describe('Spotify Cache E2E', () => {
    let serverProcess: ChildProcess;
    let mockSpotify: Server;
    let callCount = 0;

    beforeAll(async () => {
        // 1. Setup Mock Spotify Server
        mockSpotify = createServer((req, res) => {
            const url = new URL(req.url || '', `http://localhost:${MOCK_SPOTIFY_PORT}`);
            if (url.pathname === '/v1/me') {
                callCount++;
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ id: 'test_user', display_name: 'Test' }));
                return;
            }
            res.writeHead(404);
            res.end();
        }).listen(MOCK_SPOTIFY_PORT);

        // 2. Start App Server with fresh DB
        const dbPath = join(process.cwd(), 'data/test-cache.db');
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
        if (serverProcess) serverProcess.kill(9);
        if (mockSpotify) mockSpotify.close();
        const { unlinkSync, existsSync } = require('node:fs');
        const dbPath = join(process.cwd(), 'data/test-cache.db');
        if (existsSync(dbPath)) unlinkSync(dbPath);
    });

    it('should cache /api/spotify/me calls', async () => {
        const token = 'test-token';
        
        // First call - should hit mock
        callCount = 0;
        const res1 = await fetch(`http://localhost:${PORT}/api/spotify/me`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        expect(res1.ok).toBe(true);
        const data1 = await res1.json();
        expect(data1.id).toBe('test_user');
        expect(callCount).toBe(1);

        // Second call - should hit cache
        const res2 = await fetch(`http://localhost:${PORT}/api/spotify/me`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        expect(res2.ok).toBe(true);
        const data2 = await res2.json();
        expect(data2.id).toBe('test_user');
        expect(callCount).toBe(1); // STILL 1 because it followed the cache!
    });
});
