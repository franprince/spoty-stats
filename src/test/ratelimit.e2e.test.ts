import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { createServer, Server } from 'node:http';

const SERVER_PATH = join(process.cwd(), 'src/server/index.ts');
const PORT = 3019;
const MOCK_SPOTIFY_PORT = 3020;
const INTERNAL_SECRET = 'ratelimit-test-secret';

describe('Spotify Rate Limit E2E', () => {
    let serverProcess: ChildProcess;
    let mockSpotify: Server;
    let callCount = 0;
    let shouldRateLimit = true;

    beforeAll(async () => {
        // 1. Setup Mock Spotify Server
        mockSpotify = createServer((req, res) => {
            const url = new URL(req.url || '', `http://localhost:${MOCK_SPOTIFY_PORT}`);
            if (url.pathname === '/v1/me') {
                callCount++;
                if (shouldRateLimit) {
                    shouldRateLimit = false; // Only rate limit once
                    res.writeHead(429, { 'Retry-After': '2', 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: 'Too many requests' }));
                } else {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ id: 'test_user', display_name: 'Test' }));
                }
                return;
            }
            res.writeHead(404);
            res.end();
        }).listen(MOCK_SPOTIFY_PORT);

        // 2. Start App Server with fresh DB
        const dbPath = join(process.cwd(), 'data/test-ratelimit.db');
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
        const dbPath = join(process.cwd(), 'data/test-ratelimit.db');
        if (existsSync(dbPath)) unlinkSync(dbPath);
    });

    it('should retry on 429 and eventually succeed', async () => {
        const token = 'test-token';
        
        callCount = 0;
        shouldRateLimit = true;
        
        const startTime = Date.now();
        const res = await fetch(`http://localhost:${PORT}/api/spotify/me`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        const endTime = Date.now();
        
        expect(res.ok).toBe(true);
        const data = await res.json();
        expect(data.id).toBe('test_user');
        expect(callCount).toBe(2); // One 429, one 200
        
        // Should have waited at least 2 seconds (as per Retry-After)
        expect(endTime - startTime).toBeGreaterThan(2000);
    }, 10000); // Increased timeout for retry wait
});
