import { describe, it, expect } from 'vitest';
import { spawn } from 'node:child_process';
import { join } from 'node:path';

const SERVER_PATH = join(process.cwd(), 'src/server/index.ts');

describe('SSR XSS Reproduction', () => {
    it('should properly escape tokens to prevent XSS in SSR HTML', { timeout: 30000 }, async () => {
        const port = 3008;
        const proc = spawn('bun', [SERVER_PATH], {
            env: { ...process.env, PORT: port.toString(), NODE_ENV: 'development' }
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
            throw new Error('Server failed to start on port 3008');
        }

        try {
            // Malicious payload in the cookie (no semicolon as the parser stops at it)
            // But we can still break out of the string or the script tag
            const maliciousToken = "</script><script>alert(1)</script>";
            const res = await fetch(`http://localhost:${port}/`, {
                headers: {
                    'Cookie': `spotify_access_token=${maliciousToken}`
                }
            });

            const html = await res.text();
            
            // Vulnerable: window.__INITIAL_TOKEN__ = '</script><script>alert(1)</script>'
            // Fixed: window.__INITIAL_TOKEN__ = "</script><script>alert(1)</script>" (but escaped)
            
            expect(html).not.toContain(`window.__INITIAL_TOKEN__ = '${maliciousToken}'`);
            const escapedExpected = JSON.stringify(maliciousToken).replace(/</g, '\\u003c');
            expect(html).toContain(`window.__INITIAL_TOKEN__ = ${escapedExpected}`);
        } finally {
            proc.kill();
        }
    });
});
