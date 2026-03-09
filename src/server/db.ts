import { Database } from 'bun:sqlite';

const dbPath = process.env.DB_PATH || 'data/spoty.db';
export const db = new Database(dbPath);

export const initDb = () => {
    // Enable WAL mode for better concurrent performance
    db.query('PRAGMA journal_mode = WAL;').run();

    // Create play_history table
    // played_at is the PRIMARY KEY to natively prevent duplicate track entries
    db.query(`
        CREATE TABLE IF NOT EXISTS play_history (
            played_at TEXT PRIMARY KEY,
            track_id TEXT NOT NULL,
            track_name TEXT NOT NULL,
            artist_names TEXT NOT NULL,
            album_image TEXT,
            popularity INTEGER
        );
    `).run();

    // Add table to cache Playwright fetches from Everynoise
    db.run(`
        CREATE TABLE IF NOT EXISTS artist_genres (
            artist_name TEXT PRIMARY KEY,
            genres TEXT NOT NULL
        )
    `);

    console.log(`Database initialized at ${dbPath}`);
};
