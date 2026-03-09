import '@testing-library/jest-dom'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'
import crypto from 'node:crypto'

// Polyfill for crypto in jsdom environment for tests
if (typeof window !== 'undefined') {
    // @ts-ignore
    if (!window.crypto) {
        // @ts-ignore - Bypass type mismatch between Node and DOM SubtleCrypto
        window.crypto = {
            subtle: (crypto as any).webcrypto.subtle
        } as any;
    }

    // Mock window.location
    if (!window.location.origin) {
        Object.defineProperty(window, 'location', {
            value: {
                origin: 'http://localhost:5173',
                href: 'http://localhost:5173'
            },
            writable: true
        });
    }
}

// Run cleanup after each test case (e.g. clearing jsdom)
afterEach(() => {
    cleanup()
})
