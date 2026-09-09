import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { unlinkSync, existsSync } from 'node:fs';

const SERVER_PATH = join(process.cwd(), 'src/server/index.ts');
const PORT = 3015;
const INTERNAL_SECRET = 'filter-test-secret';
const DB_PATH = join(process.cwd(), 'data/test-filter.db');

describe('Dashboard Filter E2E', () => {
    let serverProcess: ChildProcess;

    beforeAll(async () => {
        // Clean up old test DB if it exists
        if (existsSync(DB_PATH)) {
            try { unlinkSync(DB_PATH); } catch (e) {}
        }

        serverProcess = spawn('bun', [SERVER_PATH], {
            env: { 
                ...process.env, 
                INTERNAL_SECRET, 
                PORT: PORT.toString(), 
                DB_PATH,
                NODE_ENV: 'development' 
            }
        });

        // Wait for server to be ready
        let ready = false;
        for (let i = 0; i < 20; i++) {
            try {
                const res = await fetch(`http://localhost:${PORT}/api/health`);
                if (res.ok) {
                    ready = true;
                    break;
                }
            } catch (e) {}
            await new Promise(resolve => setTimeout(resolve, 500));
        }
        if (!ready) {
            serverProcess.kill();
            throw new Error('Server failed to start on port ' + PORT);
        }
    });

    afterAll(() => {
        if (serverProcess) serverProcess.kill();
        // Clean up test DB
        if (existsSync(DB_PATH)) {
            try { 
                // DB might be locked if server is still closing
                setTimeout(() => {
                    try { unlinkSync(DB_PATH); } catch (e) {}
                    try { unlinkSync(DB_PATH + '-wal'); } catch (e) {}
                    try { unlinkSync(DB_PATH + '-shm'); } catch (e) {}
                }, 1000);
            } catch (e) {}
        }
    });

    it('should correctly filter top tracks for the last 4 weeks', async () => {
        const now = new Date();
        // Using UTC to match server logic
        const twoWeeksAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000).toISOString();
        const sixWeeksAgo = new Date(now.getTime() - 42 * 24 * 60 * 60 * 1000).toISOString();

        const importData = {
            play_history: [
                {
                    played_at: twoWeeksAgo,
                    track_id: 'recent-track',
                    track_name: 'Recent Track',
                    artist_names: 'Artist A',
                    album_name: 'Album A',
                    duration_ms: 180000,
                    popularity: 50
                },
                {
                    played_at: sixWeeksAgo,
                    track_id: 'old-track',
                    track_name: 'Old Track',
                    artist_names: 'Artist B',
                    album_name: 'Album B',
                    duration_ms: 180000,
                    popularity: 50
                }
            ]
        };

        // Import data
        const importRes = await fetch(`http://localhost:${PORT}/api/import`, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'X-Internal-Secret': INTERNAL_SECRET
            },
            body: JSON.stringify(importData)
        });
        expect(importRes.ok).toBe(true);

        // Fetch top items with short_term (4 weeks)
        const filterRes = await fetch(`http://localhost:${PORT}/api/stats/top-items?type=tracks&time_range=short_term`, {
            headers: { 'X-Internal-Secret': INTERNAL_SECRET }
        });
        const filterData = await filterRes.json();

        // The bug causes date('now', '-4 weeks') to return NULL.
        // In SQLite, played_at > NULL is NULL (falsy in WHERE).
        // So filterData.items will be 0 before the fix.
        
        expect(filterData.items).toHaveLength(1);
        expect(filterData.items[0].id).toBe('recent-track');
    });
});
