import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, ChildProcess } from 'node:child_process';
import { join } from 'node:path';

const SERVER_PATH = join(process.cwd(), 'src/server/index.ts');
const PORT = 3009;
const INTERNAL_SECRET = 'sync-test-secret';

describe('Sync API E2E', () => {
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
    });

    it('should trigger sync and return success message', async () => {
        const res = await fetch(`http://localhost:${PORT}/api/sync`, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'X-Internal-Secret': INTERNAL_SECRET
            },
            body: JSON.stringify({ token: 'mock-token' })
        });

        expect(res.ok).toBe(true);
        const data = await res.json();
        // Updated message in the future implementation
        expect(data.message).toMatch(/Sync started/i);
    });

    it('should prevent concurrent syncs via isSyncing guard', async () => {
        // First sync
        const res1 = await fetch(`http://localhost:${PORT}/api/sync`, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'X-Internal-Secret': INTERNAL_SECRET
            },
            body: JSON.stringify({ token: 'mock-token' })
        });
        expect(res1.ok).toBe(true);

        // Immediate second sync
        const res2 = await fetch(`http://localhost:${PORT}/api/sync`, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'X-Internal-Secret': INTERNAL_SECRET
            },
            body: JSON.stringify({ token: 'mock-token' })
        });
        
        const data2 = await res2.json();
        expect(data2.message).toContain('Sync already in progress');
    });
});
