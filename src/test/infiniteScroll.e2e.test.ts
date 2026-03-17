import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, ChildProcess } from 'node:child_process';
import { join } from 'node:path';

const SERVER_PATH = join(process.cwd(), 'src/server/index.ts');
const PORT = 3010;
const INTERNAL_SECRET = 'scroll-test-secret';

describe('Infinite Scroll E2E', () => {
    let serverProcess: ChildProcess;

    beforeAll(async () => {
        serverProcess = spawn('bun', [SERVER_PATH], {
            env: { 
                ...process.env, 
                INTERNAL_SECRET, 
                PORT: PORT.toString(), 
                NODE_ENV: 'development' 
            }
        });

        for (let i = 0; i < 20; i++) {
            try {
                const res = await fetch(`http://localhost:${PORT}/api/stats/summary`);
                if (res.status === 401 || res.ok) {
                    break;
                }
            } catch (e) {}
            await new Promise(resolve => setTimeout(resolve, 500));
        }
    });

    afterAll(() => {
        if (serverProcess) serverProcess.kill();
    });

    it('should correctly return has_more flag', async () => {
        // 1. Reset DB
        await fetch(`http://localhost:${PORT}/api/reset`, {
            method: 'DELETE',
            headers: { 'X-Internal-Secret': INTERNAL_SECRET }
        });

        // 2. Import 100 items
        const plays = [];
        for (let i = 0; i < 100; i++) {
            plays.push({
                played_at: new Date(Date.now() - i * 1000).toISOString(),
                track_id: `track-${i}`,
                track_name: `Track ${i}`,
                artist_names: 'Artist',
                album_name: 'Album'
            });
        }

        await fetch(`http://localhost:${PORT}/api/import`, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'X-Internal-Secret': INTERNAL_SECRET
            },
            body: JSON.stringify({ play_history: plays })
        });

        // 3. Fetch history with limit 100
        const res = await fetch(`http://localhost:${PORT}/api/history?limit=100`);
        const data = await res.json();

        // FIXED BEHAVIOR: Returns items AND has_more: false (since exactly 100 items exist)
        expect(data.items).toBeDefined();
        expect(data.items.length).toBe(100);
        expect(data.has_more).toBe(false);

        // 4. Seed 1 more item (total 101)
        await fetch(`http://localhost:${PORT}/api/import`, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'X-Internal-Secret': INTERNAL_SECRET
            },
            body: JSON.stringify({ 
                play_history: [{
                    played_at: new Date().toISOString(),
                    track_id: `track-101`,
                    track_name: `Track 101`,
                    artist_names: 'Artist',
                    album_name: 'Album'
                }] 
            })
        });

        // 5. Fetch history with limit 100 again
        const res2 = await fetch(`http://localhost:${PORT}/api/history?limit=100`);
        const data2 = await res2.json();

        expect(data2.items.length).toBe(100);
        expect(data2.has_more).toBe(true); // Now it should be true
    });
});
