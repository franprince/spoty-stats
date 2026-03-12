import { describe, it, expect, vi } from 'vitest';
import { render } from '../entry-server';

// Mock matchMedia for framer-motion/Lucide compatibility in jsdom if needed
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation(query => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(), // deprecated
    removeListener: vi.fn(), // deprecated
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

describe('SSR Rendering', () => {
  it('should render the login page when no token is provided', async () => {
    const { html } = await render('/', null, 'http://localhost');
    
    expect(html).toContain('Spoty');
    expect(html).toContain('Stats');
    expect(html).toContain('Connect with Spotify');
  });

  it('should render the application shell when a token is provided', async () => {
    const { html } = await render('/dashboard', 'fake-token', 'http://localhost');
    
    // AuthenticatedApp renders a div with specific content
    // We expect the app core to be present
    expect(html).toContain('app-main');
  });
});
