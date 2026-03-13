import { Database } from 'bun:sqlite';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const DB_PATH = process.env.DB_PATH || 'data/spoty.db';
const SONGS_PATH = 'temp_data/top50songs.json';
const ARTISTS_PATH = 'temp_data/top50artists.json';

const db = new Database(DB_PATH);

function populate() {
    console.log('[POPULATE] Starting data population...');

    // 1. Load data
    const songsData = JSON.parse(readFileSync(SONGS_PATH, 'utf-8'));
    const artistsData = JSON.parse(readFileSync(ARTISTS_PATH, 'utf-8'));

    db.transaction(() => {
        // Clear existing top items (optional, but good for fresh start)
        db.run('DELETE FROM user_top_tracks');
        db.run('DELETE FROM user_top_artists');

        // 2. Populate Songs and Tracks
        console.log('[POPULATE] Populating tracks...');
        songsData.items.forEach((item: any, index: number) => {
            const track = item;
            const artistNames = track.artists.map((a: any) => a.name).join(', ');
            const artistIds = track.artists.map((a: any) => a.id).join(', ');
            const albumImage = track.album?.images?.[0]?.url || null;
            const albumName = track.album?.name || null;
            const albumId = track.album?.id || null;

            db.run(`
                INSERT OR REPLACE INTO tracks (
                    id, name, artist_names, artist_ids, album_name, album_id, album_image, 
                    popularity, duration_ms, release_date, track_number, disc_number, 
                    explicit, is_local, uri, raw_json
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `, [
                track.id,
                track.name,
                artistNames,
                artistIds,
                albumName,
                albumId,
                albumImage,
                track.popularity,
                track.duration_ms,
                track.album?.release_date || null,
                track.track_number,
                track.disc_number,
                track.explicit ? 1 : 0,
                track.is_local ? 1 : 0,
                track.uri,
                JSON.stringify(track)
            ]);

            // Add to top tracks (rank is index + 1)
            db.run(`
                INSERT OR REPLACE INTO user_top_tracks (rank, track_id)
                VALUES (?, ?)
            `, [index + 1, track.id]);
        });

        // 3. Populate Artists
        console.log('[POPULATE] Populating artists...');
        artistsData.items.forEach((item: any, index: number) => {
            const artist = item;
            const image = artist.images?.[0]?.url || null;

            db.run(`
                INSERT OR REPLACE INTO artists (
                    id, name, image, popularity, followers, genres, 
                    external_url, href, uri, raw_json
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `, [
                artist.id,
                artist.name,
                image,
                artist.popularity,
                artist.followers?.total || 0,
                JSON.stringify(artist.genres || []),
                artist.external_urls?.spotify || null,
                artist.href,
                artist.uri,
                JSON.stringify(artist)
            ]);

            // Add to top artists (rank is index + 1)
            db.run(`
                INSERT OR REPLACE INTO user_top_artists (rank, artist_id)
                VALUES (?, ?)
            `, [index + 1, artist.id]);
        });
    })();

    console.log('[POPULATE] Successfully populated top content.');
}

try {
    populate();
} catch (error) {
    console.error('[POPULATE] Error during population:', error);
    process.exit(1);
}
