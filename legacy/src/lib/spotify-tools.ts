export interface SpotifyUser {
    id: string;
    display_name: string;
}

export interface SpotifyArtist {
    id: string;
    name: string;
    images: { url: string }[];
}

export interface SpotifyAlbum {
    id: string;
    name: string;
    release_date: string;
    album_type: string;
    images: { url: string }[];
}

export interface SpotifyTrack {
    id: string;
    name: string;
    uri: string;
}

export interface SpotifyPlaylist {
    id: string;
    name: string;
    external_urls: { spotify: string };
}

export class SpotifyToolsClient {
    private accessToken: string;

    constructor(accessToken: string) {
        this.accessToken = accessToken;
    }

    private async fetchUrl<T>(url: string, options: RequestInit = {}): Promise<T> {
        const headers: Record<string, string> = {
            Authorization: `Bearer ${this.accessToken}`,
            ...(options.headers as Record<string, string>),
        };

        if (options.body !== undefined) {
            headers['Content-Type'] = 'application/json';
        }

        if (options.method === 'GET' || !options.method) {
            delete headers['Content-Type'];
        }

        const response = await fetch(url, {
            ...options,
            headers,
        });

        if (!response.ok) {
            const error = await response.json();
            throw new Error(`Spotify API Error: ${error.error?.message || response.statusText}`);
        }

        return response.json();
    }

    private fetchApi<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
        return this.fetchUrl<T>(`https://api.spotify.com/v1${endpoint}`, options);
    }

    async getCurrentUser(): Promise<SpotifyUser> {
        return this.fetchApi<SpotifyUser>('/me');
    }

    async searchArtist(query: string): Promise<SpotifyArtist[]> {
        const data = await this.fetchApi<{ artists: { items: SpotifyArtist[] } }>(`/search?q=${encodeURIComponent(query)}&type=artist&limit=10`);
        return data.artists.items;
    }

    async getArtistAlbums(artistId: string, includeGroups: string = 'album,single'): Promise<SpotifyAlbum[]> {
        let allAlbums: SpotifyAlbum[] = [];
        type AlbumsPage = { items: SpotifyAlbum[]; next: string | null };
        const qs = new URLSearchParams({ include_groups: includeGroups, limit: '10' });
        let nextUrl: string | null = `https://api.spotify.com/v1/artists/${artistId}/albums?${qs.toString()}`;

        do {
            const page: AlbumsPage = await this.fetchUrl<AlbumsPage>(nextUrl!);
            allAlbums = allAlbums.concat(page.items);
            nextUrl = page.next;
        } while (nextUrl);

        return allAlbums;
    }

    async getAlbumTracks(albumId: string): Promise<SpotifyTrack[]> {
        let allTracks: SpotifyTrack[] = [];
        type TracksPage = { items: SpotifyTrack[]; next: string | null };
        const qs = new URLSearchParams({ limit: '10' });
        let nextUrl: string | null = `https://api.spotify.com/v1/albums/${albumId}/tracks?${qs.toString()}`;

        do {
            const page: TracksPage = await this.fetchUrl<TracksPage>(nextUrl!);
            allTracks = allTracks.concat(page.items);
            nextUrl = page.next;
        } while (nextUrl);

        return allTracks;
    }

    async createPlaylist(name: string, description: string): Promise<SpotifyPlaylist> {
        return this.fetchApi<SpotifyPlaylist>('/me/playlists', {
            method: 'POST',
            body: JSON.stringify({
                name,
                description,
                public: true
            })
        });
    }

    async addTracksToPlaylist(playlistId: string, trackUris: string[]): Promise<void> {
        const chunkSize = 100;
        for (let i = 0; i < trackUris.length; i += chunkSize) {
            const chunk = trackUris.slice(i, i + chunkSize);
            await this.fetchApi(`/playlists/${playlistId}/items`, {
                method: 'POST',
                body: JSON.stringify({ uris: chunk })
            });
        }
    }
}
