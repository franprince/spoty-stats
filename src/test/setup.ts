import '@testing-library/jest-dom'
import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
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

    // Mock IntersectionObserver
    class IntersectionObserver {
        observe = vi.fn();
        disconnect = vi.fn();
        unobserve = vi.fn();
    }
    Object.defineProperty(window, 'IntersectionObserver', {
        writable: true,
        configurable: true,
        value: IntersectionObserver
    });
    Object.defineProperty(global, 'IntersectionObserver', {
        writable: true,
        configurable: true,
        value: IntersectionObserver
    });
}

import * as React from 'react';

// Global Mocks for UI Libraries
vi.mock('lucide-react', () => {
    const icons = {
        Sparkles: (props: any) => React.createElement('div', { 'data-testid': 'icon-sparkles', ...props }),
        History: (props: any) => React.createElement('div', { 'data-testid': 'icon-history', ...props }),
        User: (props: any) => React.createElement('div', { 'data-testid': 'icon-user', ...props }),
        Plus: (props: any) => React.createElement('div', { 'data-testid': 'icon-plus', ...props }),
        Search: (props: any) => React.createElement('div', { 'data-testid': 'icon-search', ...props }),
        ArrowRight: (props: any) => React.createElement('div', { 'data-testid': 'icon-arrow-right', ...props }),
        ArrowLeft: (props: any) => React.createElement('div', { 'data-testid': 'icon-arrow-left', ...props }),
        RefreshCw: (props: any) => React.createElement('div', { 'data-testid': 'icon-refresh-cw', ...props }),
        Settings: (props: any) => React.createElement('div', { 'data-testid': 'icon-settings', ...props }),
        ChevronRight: (props: any) => React.createElement('div', { 'data-testid': 'icon-chevron-right', ...props }),
        ChevronDown: (props: any) => React.createElement('div', { 'data-testid': 'icon-chevron-down', ...props }),
        Calendar: (props: any) => React.createElement('div', { 'data-testid': 'icon-calendar', ...props }),
        Clock: (props: any) => React.createElement('div', { 'data-testid': 'icon-clock', ...props }),
        Trash2: (props: any) => React.createElement('div', { 'data-testid': 'icon-trash-2', ...props }),
        Check: (props: any) => React.createElement('div', { 'data-testid': 'icon-check', ...props }),
        X: (props: any) => React.createElement('div', { 'data-testid': 'icon-x', ...props }),
        AlertTriangle: (props: any) => React.createElement('div', { 'data-testid': 'icon-alert-triangle', ...props }),
        Info: (props: any) => React.createElement('div', { 'data-testid': 'icon-info', ...props }),
        ExternalLink: (props: any) => React.createElement('div', { 'data-testid': 'icon-external-link', ...props }),
        Trophy: (props: any) => React.createElement('div', { 'data-testid': 'icon-trophy', ...props }),
        Award: (props: any) => React.createElement('div', { 'data-testid': 'icon-award', ...props }),
        Music: (props: any) => React.createElement('div', { 'data-testid': 'icon-music', ...props }),
        Globe: (props: any) => React.createElement('div', { 'data-testid': 'icon-globe', ...props }),
        TrendingUp: (props: any) => React.createElement('div', { 'data-testid': 'icon-trending-up', ...props }),
        Play: (props: any) => React.createElement('div', { 'data-testid': 'icon-play', ...props }),
        Pause: (props: any) => React.createElement('div', { 'data-testid': 'icon-pause', ...props }),
        SkipForward: (props: any) => React.createElement('div', { 'data-testid': 'icon-skip-forward', ...props }),
        SkipBack: (props: any) => React.createElement('div', { 'data-testid': 'icon-skip-back', ...props }),
        List: (props: any) => React.createElement('div', { 'data-testid': 'icon-list', ...props }),
        Grid: (props: any) => React.createElement('div', { 'data-testid': 'icon-grid', ...props }),
        Layers: (props: any) => React.createElement('div', { 'data-testid': 'icon-layers', ...props }),
        Layout: (props: any) => React.createElement('div', { 'data-testid': 'icon-layout', ...props }),
        LayoutGrid: (props: any) => React.createElement('div', { 'data-testid': 'icon-layout-grid', ...props }),
        Zap: (props: any) => React.createElement('div', { 'data-testid': 'icon-zap', ...props }),
        Shield: (props: any) => React.createElement('div', { 'data-testid': 'icon-shield', ...props }),
        Mail: (props: any) => React.createElement('div', { 'data-testid': 'icon-mail', ...props }),
        Server: (props: any) => React.createElement('div', { 'data-testid': 'icon-server', ...props }),
        Activity: (props: any) => React.createElement('div', { 'data-testid': 'icon-activity', ...props }),
        Database: (props: any) => React.createElement('div', { 'data-testid': 'icon-database', ...props }),
        LogOut: (props: any) => React.createElement('div', { 'data-testid': 'icon-log-out', ...props }),
        Menu: (props: any) => React.createElement('div', { 'data-testid': 'icon-menu', ...props }),
        CheckCircle2: (props: any) => React.createElement('div', { 'data-testid': 'icon-check-circle-2', ...props }),
        Download: (props: any) => React.createElement('div', { 'data-testid': 'icon-download', ...props }),
        Library: (props: any) => React.createElement('div', { 'data-testid': 'icon-library', ...props }),
        Mic2: (props: any) => React.createElement('div', { 'data-testid': 'icon-mic2', ...props }),
        Share2: (props: any) => React.createElement('div', { 'data-testid': 'icon-share2', ...props }),
        Eye: (props: any) => React.createElement('div', { 'data-testid': 'icon-eye', ...props }),
        EyeOff: (props: any) => React.createElement('div', { 'data-testid': 'icon-eye-off', ...props }),
        Lock: (props: any) => React.createElement('div', { 'data-testid': 'icon-lock', ...props }),
        UnLock: (props: any) => React.createElement('div', { 'data-testid': 'icon-unlock', ...props }),
        Moon: (props: any) => React.createElement('div', { 'data-testid': 'icon-moon', ...props }),
        Sun: (props: any) => React.createElement('div', { 'data-testid': 'icon-sun', ...props }),
        Medal: (props: any) => React.createElement('div', { 'data-testid': 'icon-medal', ...props }),
        Upload: (props: any) => React.createElement('div', { 'data-testid': 'icon-upload', ...props }),
        RefreshCcw: (props: any) => React.createElement('div', { 'data-testid': 'icon-refresh-ccw', ...props }),
        ChevronLeft: (props: any) => React.createElement('div', { 'data-testid': 'icon-chevron-left', ...props }),
        Loader2: (props: any) => React.createElement('div', { 'data-testid': 'icon-loader2', ...props }),
        Ban: (props: any) => React.createElement('div', { 'data-testid': 'icon-ban', ...props }),
    };

    return new Proxy(icons, {
        get: (target, prop) => {
            if (prop in target) return (target as any)[prop];
            if (typeof prop === 'string' && prop[0] === prop[0].toUpperCase()) {
                return (props: any) => React.createElement('div', { 'data-testid': `icon-${prop.toLowerCase()}`, ...props });
            }
            return (target as any)[prop];
        },
        getOwnPropertyDescriptor(target, prop) {
            if (typeof prop === 'string' && prop[0] === prop[0].toUpperCase()) {
                return {
                    enumerable: true,
                    configurable: true,
                };
            }
            return Object.getOwnPropertyDescriptor(target, prop);
        },
    });
});

vi.mock('framer-motion', () => {
    const motionProxy = new Proxy({}, {
        get: (_target, tagName) => {
            return (props: any) => {
                const { children, initial, animate, exit, transition, whileHover, whileTap, variants, ...rest } = props;
                return React.createElement(tagName as any, rest, children);
            };
        }
    });

    return {
        motion: motionProxy,
        AnimatePresence: ({ children }: any) => children,
        useAnimation: () => ({ start: vi.fn(), stop: vi.fn() }),
        useScroll: () => ({ scrollYProgress: { onChange: vi.fn(), on: vi.fn() } }),
        useTransform: () => ({ get: vi.fn() }),
        useSpring: (v: any) => v,
        useReducedMotion: () => false,
    };
});

// Run cleanup after each test case (e.g. clearing jsdom)
afterEach(() => {
    cleanup()
})
