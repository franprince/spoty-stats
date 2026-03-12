/** @vitest-environment jsdom */
import { render } from '@testing-library/react';
import { expect, test, describe, vi } from 'vitest';
import { TopItems } from '../TopItems';
import '@testing-library/jest-dom';

// Mock framer-motion to avoid issues with animation in tests
vi.mock('framer-motion', () => ({
    motion: {
        div: ({ children, className, ...props }: any) => <div className={className} {...props}>{children}</div>,
    },
}));

const mockArtists = [
    {
        id: '1',
        name: 'Artist 1',
        images: [{ url: 'artist1.jpg', height: 300, width: 300 }],
        followers: { total: 1000 }
    }
];

const mockTracks = [
    {
        id: '2',
        name: 'Track 1',
        album: {
            images: [{ url: 'track1.jpg', height: 300, width: 300 }]
        },
        artists: [{ name: 'Artist 1' }]
    }
];

describe('TopItems', () => {
    test('renders artist thumbnails as circular', () => {
        render(<TopItems items={mockArtists} type="artists" />);
        const artistThumbnail = document.querySelector('.overflow-hidden.rounded-full');
        expect(artistThumbnail).toBeInTheDocument();
    });

    test('renders track thumbnails with rounded corners', () => {
        render(<TopItems items={mockTracks} type="tracks" />);
        const trackThumbnail = document.querySelector('.overflow-hidden.rounded-2xl');
        const trackRing = document.querySelector('.ring-1.rounded-2xl');
        expect(trackThumbnail).toBeInTheDocument();
        expect(trackRing).toBeInTheDocument();
    });

    test('artist container should have rounded-full class', () => {
        const { container } = render(<TopItems items={mockArtists} type="artists" />);
        const shadowContainer = container.querySelector('.shadow-xl.rounded-full');
        const artistRing = container.querySelector('.ring-1.rounded-full');
        expect(shadowContainer).toBeInTheDocument();
        expect(artistRing).toBeInTheDocument();
    });
});
