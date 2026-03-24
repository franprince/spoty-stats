import { Database } from 'bun:sqlite';

export let db: Database;

const logQuery = (sql: string, duration: number, params?: any) => {
    // Update performance metrics
    stats.totalQueries++;
    stats.totalDuration += duration;
    if (duration > stats.slowestDuration) {
        stats.slowestDuration = duration;
        stats.slowestQuery = sql;
    }

    // Keep last 10 queries
    stats.lastQueries.unshift({
        sql: sql.replace(/\s+/g, ' ').trim(),
        duration,
        timestamp: new Date().toISOString()
    });
    if (stats.lastQueries.length > 10) stats.lastQueries.pop();

    const cleanSql = sql.replace(/\s+/g, ' ').trim();
    console.log(`[DB] ${cleanSql} ${params ? `| Params: ${JSON.stringify(params)}` : ''} (${duration.toFixed(2)}ms)`);
};

const stats = {
    totalQueries: 0,
    totalDuration: 0,
    slowestQuery: '',
    slowestDuration: 0,
    lastQueries: [] as { sql: string, duration: number, timestamp: string }[]
};

export const getQueryStats = () => ({
    ...stats,
    avgDuration: stats.totalQueries > 0 ? stats.totalDuration / stats.totalQueries : 0
});

// Simple wrapper to log query execution
const wrapDatabase = (database: any): Database => {
    if (database._is_wrapped) return database;
    database._is_wrapped = true;

    const originalQuery = database.query.bind(database);
    const originalRun = database.run.bind(database);

    database.query = (sql: string) => {
        const stmt = originalQuery(sql);

        if (stmt._is_wrapped) return stmt;
        stmt._is_wrapped = true;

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

    // Create tracks table for centralized metadata
    db.run(`
        CREATE TABLE IF NOT EXISTS tracks (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            artist_names TEXT NOT NULL,
            artist_ids TEXT,
            album_name TEXT,
            album_id TEXT,
            album_image TEXT,
            popularity INTEGER,
            duration_ms INTEGER,
            release_date TEXT,
            track_number INTEGER,
            disc_number INTEGER,
            explicit INTEGER,
            is_local INTEGER,
            uri TEXT,
            raw_json TEXT
        )
    `);

    // Create artists table for centralized metadata
    db.run(`
        CREATE TABLE IF NOT EXISTS artists (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            image TEXT,
            popularity INTEGER,
            followers INTEGER,
            genres TEXT,
            external_url TEXT,
            href TEXT,
            uri TEXT,
            raw_json TEXT
        )
    `);

    // Create albums table for centralized metadata
    db.run(`
        CREATE TABLE IF NOT EXISTS albums (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            image TEXT,
            last_sync_at TEXT,
            not_found INTEGER DEFAULT 0,
            raw_json TEXT
        )
    `);

    // Create user_top_artists table for rankings
    db.run(`
        CREATE TABLE IF NOT EXISTS user_top_artists (
            rank INTEGER PRIMARY KEY,
            artist_id TEXT NOT NULL,
            FOREIGN KEY (artist_id) REFERENCES artists(id)
        )
    `);

    // Create user_top_tracks table for rankings
    db.run(`
        CREATE TABLE IF NOT EXISTS user_top_tracks (
            rank INTEGER PRIMARY KEY,
            track_id TEXT NOT NULL,
            FOREIGN KEY (track_id) REFERENCES tracks(id)
        )
    `);

    // Create play_history table
    // played_at is the PRIMARY KEY to natively prevent duplicate track entries
    db.query(`
        CREATE TABLE IF NOT EXISTS play_history (
            played_at TEXT PRIMARY KEY,
            track_id TEXT NOT NULL,
            track_name TEXT NOT NULL,
            artist_names TEXT NOT NULL,
            artist_ids TEXT,
            album_name TEXT,
            album_id TEXT,
            album_image TEXT,
            popularity INTEGER,
            duration_ms INTEGER
        );
    `).run();

    // Migration logic starts here
    const tableInfo = db.query("PRAGMA table_info(play_history)").all() as any[];

    // 1. Add missing columns to play_history
    const hasDuration = tableInfo.some(col => col.name === 'duration_ms');
    if (!hasDuration) {
        console.log('[DB] Migrating: Adding duration_ms column to play_history...');
        db.run("ALTER TABLE play_history ADD COLUMN duration_ms INTEGER");
    }

    const hasAlbumFields = tableInfo.some(col => col.name === 'album_name');
    if (!hasAlbumFields) {
        console.log('[DB] Migrating: Adding album_name and album_id columns to play_history...');
        db.run("ALTER TABLE play_history ADD COLUMN album_name TEXT");
        db.run("ALTER TABLE play_history ADD COLUMN album_id TEXT");
    }

    const hasArtistIds = tableInfo.some(col => col.name === 'artist_ids');
    if (!hasArtistIds) {
        console.log('[DB] Migrating: Adding artist_ids column to play_history...');
        db.run("ALTER TABLE play_history ADD COLUMN artist_ids TEXT");
    }

    const hasRawJson = tableInfo.some(col => col.name === 'raw_json');
    if (!hasRawJson) {
        console.log('[DB] Migrating: Adding raw_json column to play_history...');
        db.run("ALTER TABLE play_history ADD COLUMN raw_json TEXT");
    }

    // 2. Add missing columns to tracks (if it existed before this update)
    const tracksInfo = db.query("PRAGMA table_info(tracks)").all() as any[];
    if (tracksInfo.length > 0) {
        const columns = [
            { name: 'artist_ids', type: 'TEXT' },
            { name: 'release_date', type: 'TEXT' },
            { name: 'track_number', type: 'INTEGER' },
            { name: 'disc_number', type: 'INTEGER' },
            { name: 'explicit', type: 'INTEGER' },
            { name: 'is_local', type: 'INTEGER' },
            { name: 'uri', type: 'TEXT' },
            { name: 'raw_json', type: 'TEXT' },
            { name: 'last_sync_at', type: 'TEXT' },
            { name: 'not_found', type: 'INTEGER DEFAULT 0' }
        ];
        for (const col of columns) {
            if (!tracksInfo.some(c => c.name === col.name)) {
                console.log(`[DB] Migrating: Adding ${col.name} column to tracks...`);
                db.run(`ALTER TABLE tracks ADD COLUMN ${col.name} ${col.type}`);
            }
        }
    }

    // 2.5 Add columns to artists
    const artistInfo = db.query("PRAGMA table_info(artists)").all() as any[];
    if (artistInfo.length > 0) {
        const columns = [
            { name: 'followers', type: 'INTEGER' },
            { name: 'genres', type: 'TEXT' },
            { name: 'external_url', type: 'TEXT' },
            { name: 'href', type: 'TEXT' },
            { name: 'uri', type: 'TEXT' },
            { name: 'raw_json', type: 'TEXT' },
            { name: 'last_sync_at', type: 'TEXT' },
            { name: 'not_found', type: 'INTEGER DEFAULT 0' }
        ];
        for (const col of columns) {
            if (!artistInfo.some(c => c.name === col.name)) {
                console.log(`[DB] Migrating: Adding ${col.name} column to artists...`);
                db.run(`ALTER TABLE artists ADD COLUMN ${col.name} ${col.type}`);
            }
        }
    }

    // 3. Populate tracks table from play_history if tracks is empty
    const trackCount = db.query("SELECT COUNT(*) as count FROM tracks").get() as { count: number };
    if (trackCount.count === 0) {
        console.log('[DB] Migrating: Populating tracks table from play_history...');
        db.run(`
            INSERT OR IGNORE INTO tracks (id, name, artist_names, artist_ids, album_name, album_id, album_image, popularity, duration_ms)
            SELECT DISTINCT track_id, track_name, artist_names, artist_ids, album_name, album_id, album_image, popularity, duration_ms
            FROM play_history
            WHERE track_id IS NOT NULL
        `);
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

    // Add table for caching Spotify API responses
    db.run(`
        CREATE TABLE IF NOT EXISTS spotify_cache (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
        )
    `);

    // Add table for pre-calculated weekly champions
    db.run(`
        CREATE TABLE IF NOT EXISTS weekly_champions (
            week TEXT PRIMARY KEY,
            track_id TEXT NOT NULL,
            track_name TEXT NOT NULL,
            artist_names TEXT NOT NULL,
            album_image TEXT,
            play_count INTEGER
        )
    `);

    // Add table for artist aliases to merge multiple IDs into one canonical ID
    db.run(`
        CREATE TABLE IF NOT EXISTS artist_aliases (
            source_id TEXT PRIMARY KEY,
            canonical_id TEXT NOT NULL,
            FOREIGN KEY (canonical_id) REFERENCES artists(id)
        )
    `);

    // Add table for track aliases to merge multiple Spotify IDs for the same song
    db.run(`
        CREATE TABLE IF NOT EXISTS track_aliases (
            source_id TEXT PRIMARY KEY,
            canonical_id TEXT NOT NULL
        )
    `);

    // Auto-populate track_aliases: find same track_name + artist_names with multiple IDs.
    // Keep the ID with the most recent play as canonical.
    db.run(`
        INSERT OR IGNORE INTO track_aliases (source_id, canonical_id)
        SELECT ph.track_id as source_id, canonical.track_id as canonical_id
        FROM play_history ph
        JOIN (
            SELECT track_name, artist_names, track_id
            FROM (
                SELECT track_name, artist_names, track_id, MAX(played_at) as last_play
                FROM play_history
                GROUP BY track_name, artist_names, track_id
            )
            GROUP BY track_name, artist_names
            HAVING MAX(last_play)
        ) canonical ON ph.track_name = canonical.track_name 
                    AND ph.artist_names = canonical.artist_names
                    AND ph.track_id != canonical.track_id
    `);

    // Add table for global stats cache (24-hour cycle)
    db.run(`
        CREATE TABLE IF NOT EXISTS global_stats_cache (
            key TEXT PRIMARY KEY,
            data TEXT NOT NULL,
            last_calculated_at TEXT NOT NULL,
            scheduled_for_date TEXT NOT NULL
        )
    `);

    // Add table for users (needed for playlist strategy)
    db.run(`
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            display_name TEXT,
            email TEXT,
            image TEXT,
            product TEXT,
            country TEXT,
            raw_json TEXT,
            updated_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
        )
    `);

    // Persistent enrichment queue: records exactly which IDs need fetching
    // and tracks their processing state across runs.
    db.run(`
        CREATE TABLE IF NOT EXISTS enrichment_queue (
            entity_type  TEXT NOT NULL CHECK(entity_type IN ('track', 'artist', 'album')),
            entity_id    TEXT NOT NULL,
            uri          TEXT,
            status       TEXT NOT NULL DEFAULT 'pending'
                             CHECK(status IN ('pending', 'processing', 'done', 'failed')),
            is_manual    INTEGER NOT NULL DEFAULT 0,
            attempts     INTEGER NOT NULL DEFAULT 0,
            error_message TEXT,
            enqueued_at  TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP),
            updated_at   TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP),
            PRIMARY KEY (entity_type, entity_id)
        )
    `);

    // Migration for country column in users
    const usersInfo = db.query("PRAGMA table_info(users)").all() as any[];
    if (usersInfo.length > 0 && !usersInfo.some(col => col.name === 'country')) {
        console.log('[DB] Migrating: Adding country column to users...');
        db.run("ALTER TABLE users ADD COLUMN country TEXT");
    }

    // Migration for error_message column
    const qInfo = db.query("PRAGMA table_info(enrichment_queue)").all() as any[];
    if (!qInfo.some(col => col.name === 'error_message')) {
        console.log('[DB] Migrating: Adding error_message column to enrichment_queue...');
        db.run("ALTER TABLE enrichment_queue ADD COLUMN error_message TEXT");
    }

    // Migration for is_manual column
    if (!qInfo.some(col => col.name === 'is_manual')) {
        console.log('[DB] Migrating: Adding is_manual column to enrichment_queue...');
        db.run("ALTER TABLE enrichment_queue ADD COLUMN is_manual INTEGER NOT NULL DEFAULT 0");
    }

    // Covering index: batch-pull queries always filter on (status, entity_type)
    db.run(`
        CREATE INDEX IF NOT EXISTS idx_enrichment_queue_status
            ON enrichment_queue (status, entity_type)
    `);

    db.run(`
        CREATE TABLE IF NOT EXISTS audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            entity_type TEXT NOT NULL,
            entity_id TEXT NOT NULL,
            action TEXT NOT NULL,
            status TEXT NOT NULL,
            message TEXT,
            created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
        )
    `);

    db.run(`CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs (created_at DESC)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs (entity_type, entity_id)`);

    console.log("[DB] Schema initialized successfully.");
};

export function addAuditLog(entity_type: string, entity_id: string, action: string, status: string, message?: string) {
    try {
        db.prepare(`
            INSERT INTO audit_logs (entity_type, entity_id, action, status, message)
            VALUES (?, ?, ?, ?, ?)
        `).run(entity_type, entity_id, action, status, message || null);
    } catch (err) {
        console.error("[DB] Failed to add audit log:", err);
    }
}

export const resetDb = () => {
    if (!db) return;

    console.log('[DB] NUCLEAR OPTION TRIGGERED: Resetting database...');

    // Drop all tables
    db.run("DROP TABLE IF EXISTS play_history");
    db.run("DROP TABLE IF EXISTS tracks");
    db.run("DROP TABLE IF EXISTS artists");
    db.run("DROP TABLE IF EXISTS albums");
    db.run("DROP TABLE IF EXISTS artist_genres");
    db.run("DROP TABLE IF EXISTS playlists");
    db.run("DROP TABLE IF EXISTS user_settings");
    db.run("DROP TABLE IF EXISTS spotify_cache");
    db.run("DROP TABLE IF EXISTS weekly_champions");
    db.run("DROP TABLE IF EXISTS artist_aliases");
    db.run("DROP TABLE IF EXISTS track_aliases");
    db.run("DROP TABLE IF EXISTS global_stats_cache");
    db.run("DROP TABLE IF EXISTS users");
    db.run("DROP TABLE IF EXISTS user_top_artists");
    db.run("DROP TABLE IF EXISTS user_top_tracks");
    db.run("DROP TABLE IF EXISTS enrichment_queue");

    // Re-initialize
    const dbPath = process.env.DB_PATH || 'data/spoty.db';
    console.log(`[DB] Re-initializing cleaned database at ${dbPath}`);

    // Use the exact same creation logic as initDb()
    db.run(`
        CREATE TABLE tracks (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            artist_names TEXT NOT NULL,
            artist_ids TEXT,
            album_name TEXT,
            album_id TEXT,
            album_image TEXT,
            popularity INTEGER,
            duration_ms INTEGER,
            release_date TEXT,
            track_number INTEGER,
            disc_number INTEGER,
            explicit INTEGER,
            is_local INTEGER,
            uri TEXT,
            raw_json TEXT,
            last_sync_at TEXT,
            not_found INTEGER DEFAULT 0
        )
    `);

    db.run(`
        CREATE TABLE artists (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            image TEXT,
            popularity INTEGER,
            followers INTEGER,
            genres TEXT,
            external_url TEXT,
            href TEXT,
            uri TEXT,
            raw_json TEXT,
            last_sync_at TEXT,
            not_found INTEGER DEFAULT 0
        )
    `);

    db.run(`
        CREATE TABLE albums (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            image TEXT,
            last_sync_at TEXT,
            not_found INTEGER DEFAULT 0,
            raw_json TEXT
        )
    `);

    db.run(`
        CREATE TABLE user_top_artists (
            rank INTEGER PRIMARY KEY,
            artist_id TEXT NOT NULL,
            FOREIGN KEY (artist_id) REFERENCES artists(id)
        )
    `);

    db.run(`
        CREATE TABLE user_top_tracks (
            rank INTEGER PRIMARY KEY,
            track_id TEXT NOT NULL,
            FOREIGN KEY (track_id) REFERENCES tracks(id)
        )
    `);

    db.run(`
        CREATE TABLE play_history (
            played_at TEXT PRIMARY KEY,
            track_id TEXT NOT NULL,
            track_name TEXT NOT NULL,
            artist_names TEXT NOT NULL,
            artist_ids TEXT,
            album_name TEXT,
            album_id TEXT,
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

    db.run(`
        CREATE TABLE spotify_cache (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
        )
    `);

    db.run(`
        CREATE TABLE weekly_champions (
            week TEXT PRIMARY KEY,
            track_id TEXT NOT NULL,
            track_name TEXT NOT NULL,
            artist_names TEXT NOT NULL,
            album_image TEXT,
            play_count INTEGER
        )
    `);

    db.run(`
        CREATE TABLE artist_aliases (
            source_id TEXT PRIMARY KEY,
            canonical_id TEXT NOT NULL,
            FOREIGN KEY (canonical_id) REFERENCES artists(id)
        )
    `);

    db.run(`
        CREATE TABLE track_aliases (
            source_id TEXT PRIMARY KEY,
            canonical_id TEXT NOT NULL
        )
    `);

    db.run(`
        CREATE TABLE global_stats_cache (
            key TEXT PRIMARY KEY,
            data TEXT NOT NULL,
            last_calculated_at TEXT NOT NULL,
            scheduled_for_date TEXT NOT NULL
        )
    `);

    db.run(`
        CREATE TABLE users (
            id TEXT PRIMARY KEY,
            display_name TEXT,
            email TEXT,
            image TEXT,
            product TEXT,
            country TEXT,
            raw_json TEXT,
            updated_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
        )
    `);

    db.run(`
        CREATE TABLE enrichment_queue (
            entity_type  TEXT NOT NULL CHECK(entity_type IN ('track', 'artist', 'album')),
            entity_id    TEXT NOT NULL,
            uri          TEXT,
            status       TEXT NOT NULL DEFAULT 'pending'
                             CHECK(status IN ('pending', 'processing', 'done', 'failed')),
            is_manual    INTEGER NOT NULL DEFAULT 0,
            attempts     INTEGER NOT NULL DEFAULT 0,
            enqueued_at  TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP),
            updated_at   TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP),
            PRIMARY KEY (entity_type, entity_id)
        )
    `);

    db.run(`
        CREATE INDEX idx_enrichment_queue_status
            ON enrichment_queue (status, entity_type)
    `);

    console.log('[DB] Database reset complete.');
};
