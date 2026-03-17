import { describe, it, expect } from 'vitest';
import { spawn } from 'node:child_process';
import { join } from 'node:path';

const SERVER_PATH = join(process.cwd(), 'src/server/index.ts');

describe('Security E2E', () => {
    it('should throw error in production if INTERNAL_SECRET is missing', async () => {
        const proc = spawn('bun', [SERVER_PATH], {
            env: { ...process.env, NODE_ENV: 'production', INTERNAL_SECRET: '' }
        });

        let output = '';
        proc.stderr.on('data', (data) => {
            output += data.toString();
        });

        const exitCode = await new Promise((resolve) => {
            proc.on('close', resolve);
            setTimeout(() => proc.kill(), 5000);
        });

        expect(output).toContain('INTERNAL_SECRET environment variable must be set in production');
        expect(exitCode).not.toBe(0);
    });

    it('should NOT throw error in development if INTERNAL_SECRET is missing', async () => {
        const proc = spawn('bun', [SERVER_PATH], {
            env: { ...process.env, NODE_ENV: 'development', INTERNAL_SECRET: '', PORT: '3006' }
        });

        let errorOutput = '';
        proc.stderr.on('data', (data) => { errorOutput += data.toString(); });

        const started = await new Promise((resolve) => {
            const timeout = setTimeout(() => {
                proc.kill();
                resolve(true);
            }, 3000);

            proc.on('close', () => {
                clearTimeout(timeout);
                resolve(false);
            });
        });

        expect(errorOutput).not.toContain('INTERNAL_SECRET environment variable must be set in production');
        expect(started).toBe(true);
        proc.kill();
    });

    it('should reject /api/reset if X-Internal-Secret is wrong', { timeout: 30000 }, async () => {
        const secret = 'test-secret';
        const port = 3007;
        const proc = spawn('bun', [SERVER_PATH], {
            env: { ...process.env, INTERNAL_SECRET: secret, PORT: port.toString(), NODE_ENV: 'development' }
        });

        let ready = false;
        for (let i = 0; i < 20; i++) {
            try {
                const checkRes = await fetch(`http://localhost:${port}/api/stats/summary`);
                if (checkRes.status === 401 || checkRes.ok) {
                    ready = true;
                    break;
                }
            } catch (e) {
                // ignore
            }
            await new Promise(resolve => setTimeout(resolve, 500));
        }

        if (!ready) {
            proc.kill();
            throw new Error('Server failed to start on port 3007');
        }

        try {
            const res = await fetch(`http://localhost:${port}/api/reset`, {
                method: 'DELETE',
                headers: { 'X-Internal-Secret': 'wrong-secret' }
            });
            expect(res.status).toBe(401);
            const data = await res.json();
            expect(data.error).toContain('Unauthorized (Internal Only)');
        } finally {
            proc.kill();
        }
    });
});
