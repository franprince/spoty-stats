import { Database } from 'bun:sqlite';

export let db: Database;

const logQuery = (sql: string, duration: number, params?: any) => {
    const cleanSql = sql.replace(/\s+/g, ' ').trim();
    console.log(`[DB] ${cleanSql} ${params ? `| Params: ${JSON.stringify(params)}` : ''} (${duration.toFixed(2)}ms)`);
};

// Simple wrapper to log query execution
const wrapDatabase = (database: any): Database => {
    const originalQuery = database.query.bind(database);
    const originalRun = database.run.bind(database);

    database.query = (sql: string) => {
        const stmt = originalQuery(sql);
        const originalAll = stmt.all.bind(stmt);
        const originalGet = stmt.get.bind(stmt);
        const originalRunStmt = stmt.run.bind(stmt);

        stmt.all = (...args: any[]) => {
            const start = performance.now();
            const result = originalAll(...args);
            logQuery(sql, performance.now() - start, args.length > 0 ? args : undefined);
            return result;
        };

        stmt.get = (...args: any[]) => {
            const start = performance.now();
            const result = originalGet(...args);
            logQuery(sql, performance.now() - start, args.length > 0 ? args : undefined);
            return result;
        };

        stmt.run = (...args: any[]) => {
            const start = performance.now();
            const result = originalRunStmt(...args);
            logQuery(sql, performance.now() - start, args.length > 0 ? args : undefined);
            return result;
        };

        return stmt;
    };

    database.run = (sql: string, ...args: any[]) => {
        const start = performance.now();
        const result = originalRun(sql, ...args);
        logQuery(sql, performance.now() - start, args.length > 0 ? args : undefined);
        return result;
    };

    return database;
};

export const initDb = () => {
    if (db) return; // Already initialized

    const dbPath = process.env.DB_PATH || 'data/spoty.db';
    const rawDb = new Database(dbPath);
    db = wrapDatabase(rawDb);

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
            popularity INTEGER,
            duration_ms INTEGER
        );
    `).run();

    // Migration: Add duration_ms if it doesn't exist (for older databases)
    const tableInfo = db.query("PRAGMA table_info(play_history)").all() as any[];
    const hasDuration = tableInfo.some(col => col.name === 'duration_ms');
    if (!hasDuration) {
        console.log('[DB] Migrating: Adding duration_ms column to play_history...');
        db.run("ALTER TABLE play_history ADD COLUMN duration_ms INTEGER");
    }

    // Add table to cache Playwright fetches from Everynoise
    db.run(`
        CREATE TABLE IF NOT EXISTS artist_genres (
            artist_name TEXT PRIMARY KEY,
            genres TEXT NOT NULL
        )
    `);

    // Add table for tools playlists
    db.run(`
        CREATE TABLE IF NOT EXISTS playlists (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            url TEXT NOT NULL,
            owner_id TEXT NOT NULL
        )
    `);

    // Add table for per-user settings
    db.run(`
        CREATE TABLE IF NOT EXISTS user_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        )
    `);

    console.log(`Database initialized at ${dbPath}`);
};

export const resetDb = () => {
    if (!db) return;

    console.log('[DB] NUCLEAR OPTION TRIGGERED: Resetting database...');
    
    // Drop all tables
    db.run("DROP TABLE IF EXISTS play_history");
    db.run("DROP TABLE IF EXISTS artist_genres");
    db.run("DROP TABLE IF EXISTS playlists");
    db.run("DROP TABLE IF EXISTS user_settings");
    
    // Re-initialize
    const dbPath = process.env.DB_PATH || 'data/spoty.db';
    console.log(`[DB] Re-initializing cleaned database at ${dbPath}`);
    
    // Reset the internal db reference to force re-init logic if needed, 
    // but here we just call the creation logic again.
    // We don't want to close the connection if we can just re-create tables.
    
    db.run(`
        CREATE TABLE play_history (
            played_at TEXT PRIMARY KEY,
            track_id TEXT NOT NULL,
            track_name TEXT NOT NULL,
            artist_names TEXT NOT NULL,
            album_image TEXT,
            popularity INTEGER,
            duration_ms INTEGER
        );
    `);

    db.run(`
        CREATE TABLE artist_genres (
            artist_name TEXT PRIMARY KEY,
            genres TEXT NOT NULL
        )
    `);

    db.run(`
        CREATE TABLE playlists (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            url TEXT NOT NULL,
            owner_id TEXT NOT NULL
        )
    `);

    db.run(`
        CREATE TABLE user_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        )
    `);

    console.log('[DB] Database reset complete.');
};
