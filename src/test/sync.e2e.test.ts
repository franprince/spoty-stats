import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, ChildProcess } from 'node:child_process';
import { join } from 'node:path';

const SERVER_PATH = join(process.cwd(), 'src/server/index.ts');
const PORT = 3012;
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

    it('should prevent concurrent syncs via isSyncing guard', async () => {
        // Send two sync requests almost simultaneously
        const [res1, res2] = await Promise.all([
            fetch(`http://localhost:${PORT}/api/sync`, {
                method: 'POST',
                headers: { 
                    'Authorization': 'Bearer mock-token',
                    'X-Internal-Secret': INTERNAL_SECRET
                }
            }),
            fetch(`http://localhost:${PORT}/api/sync`, {
                method: 'POST',
                headers: { 
                    'Authorization': 'Bearer mock-token',
                    'X-Internal-Secret': INTERNAL_SECRET
                }
            })
        ]);

        const data1 = await res1.json();
        const data2 = await res2.json();

        // One should have started, one should be in progress
        const messages = [data1.message, data2.message];
        expect(messages).toContain('Sync started...');
        expect(messages.some(m => m.includes('Sync already in progress'))).toBe(true);
    });
});
