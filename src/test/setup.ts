import '@testing-library/jest-dom'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'
import crypto from 'node:crypto'

// Polyfill for crypto in jsdom environment for tests
if (typeof window !== 'undefined' && !window.crypto) {
    // @ts-ignore
    window.crypto = crypto;
}

// Run cleanup after each test case (e.g. clearing jsdom)
afterEach(() => {
    cleanup()
})
