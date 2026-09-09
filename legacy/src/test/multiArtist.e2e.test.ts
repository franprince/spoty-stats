import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { unlinkSync, existsSync } from 'node:fs';

const SERVER_PATH = join(process.cwd(), 'src/server/index.ts');
const DB_PATH = join(process.cwd(), 'data/multi-artist-test.db');
const PORT = 3011;
const INTERNAL_SECRET = 'multi-artist-test-secret';

describe('Multi-Artist Track Resolution E2E', () => {
    let serverProcess: ChildProcess;

    beforeAll(async () => {
        if (existsSync(DB_PATH)) unlinkSync(DB_PATH);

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
        if (existsSync(DB_PATH)) {
            try { unlinkSync(DB_PATH); } catch(e) {}
        }
        // Also cleanup WAL files if they exist
        if (existsSync(DB_PATH + '-wal')) try { unlinkSync(DB_PATH + '-wal'); } catch(e) {}
        if (existsSync(DB_PATH + '-shm')) try { unlinkSync(DB_PATH + '-shm'); } catch(e) {}
    });

    it('should correctly resolve multi-artist tracks using the first artist ID', async () => {
        // 1. Seed data via /api/import
        const importData = {
            play_history: [
                {
                    played_at: '2026-03-17T10:00:00Z',
                    track_id: 'track1',
                    track_name: 'Multi Artist Song',
                    artist_names: 'Artist A, Artist B',
                    artist_ids: 'artistA, artistB',
                    album_name: 'Album X',
                    album_id: 'albumX',
                    duration_ms: 180000,
                    popularity: 50
                }
            ],
            artist_aliases: [
                { source_id: 'artistA', canonical_id: 'canonicalArtist' }
            ],
            artists: [
                { id: 'canonicalArtist', name: 'Canonical Artist A' }
            ]
        };

        const importRes = await fetch(`http://localhost:${PORT}/api/import`, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'X-Internal-Secret': INTERNAL_SECRET
            },
            body: JSON.stringify(importData)
        });
        expect(importRes.ok).toBe(true);

        // 2. Clear stats cache to force recalculation if necessary (though top-items isn't cached in global_stats_cache)
        
        // 3. Check /api/stats/top-items?type=artists
        const topArtistsRes = await fetch(`http://localhost:${PORT}/api/stats/top-items?type=artists&limit=10`);
        expect(topArtistsRes.ok).toBe(true);
        const topArtists = await topArtistsRes.json();
        
        // The track has "artistA, artistB". artistA is aliased to "canonicalArtist".
        // The query should join on the first artist "artistA" and resolve to "canonicalArtist".
        expect(topArtists.items).toContainEqual(expect.objectContaining({
            id: 'canonicalArtist'
        }));

        // 4. Check /api/artist-stats?id=canonicalArtist
        const artistStatsRes = await fetch(`http://localhost:${PORT}/api/artist-stats?id=canonicalArtist`);
        expect(artistStatsRes.ok).toBe(true);
        const artistStats = await artistStatsRes.json();
        
        expect(artistStats.total_plays).toBe(1);
        expect(artistStats.top_tracks).toContainEqual(expect.objectContaining({
            track_id: 'track1'
        }));
    });
});
