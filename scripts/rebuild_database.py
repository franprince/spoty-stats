import sqlite3
import json
import shutil
from pathlib import Path

# Paths
DB_PATH = Path("data/spoty.db")
BACKUP_PATH = Path("data/spoty.db.bak")
ARTISTS_JSON = Path("temp_data/artists.json")
HISTORY_JSON = Path("temp_data/history.json")
ALIASES_JSON = Path("data/artist_aliases.json")

def backup_db():
    if DB_PATH.exists():
        print(f"Creating backup at {BACKUP_PATH}...")
        shutil.copy2(DB_PATH, BACKUP_PATH)
    else:
        print("No database found to backup.")

def reset_and_init_db():
    print(f"Resetting and initializing database at {DB_PATH}...")
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()

    # Drop tables
    tables = [
        "play_history", "tracks", "artists", "artist_genres", 
        "playlists", "user_settings", "spotify_cache", 
        "weekly_champions", "users", "user_top_artists", "user_top_tracks"
    ]
    for table in tables:
        cursor.execute(f"DROP TABLE IF EXISTS {table}")

    # Create tables based on src/server/db.ts
    cursor.execute("""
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
            raw_json TEXT
        )
    """)

    cursor.execute("""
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
            raw_json TEXT
        )
    """)

    cursor.execute("""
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
            duration_ms INTEGER,
            raw_json TEXT
        )
    """)

    cursor.execute("""
        CREATE TABLE artist_genres (
            artist_name TEXT PRIMARY KEY,
            genres TEXT NOT NULL
        )
    """)

    cursor.execute("""
        CREATE TABLE playlists (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            url TEXT NOT NULL,
            owner_id TEXT NOT NULL
        )
    """)

    cursor.execute("""
        CREATE TABLE user_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        )
    """)

    cursor.execute("""
        CREATE TABLE spotify_cache (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
        )
    """)

    cursor.execute("""
        CREATE TABLE weekly_champions (
            week TEXT PRIMARY KEY,
            track_id TEXT NOT NULL,
            track_name TEXT NOT NULL,
            artist_names TEXT NOT NULL,
            album_image TEXT,
            play_count INTEGER
        )
    """)

    cursor.execute("""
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
    """)
    
    cursor.execute("""
        CREATE TABLE user_top_artists (
            rank INTEGER PRIMARY KEY,
            artist_id TEXT NOT NULL,
            FOREIGN KEY (artist_id) REFERENCES artists(id)
        )
    """)

    cursor.execute("""
        CREATE TABLE user_top_tracks (
            rank INTEGER PRIMARY KEY,
            track_id TEXT NOT NULL,
            FOREIGN KEY (track_id) REFERENCES tracks(id)
        )
    """)

    conn.commit()
    conn.close()
    print("Database reset and initialization complete.")

def import_data():
    print("Importing data...")
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()

    # Import Artists
    if ARTISTS_JSON.exists():
        print(f"Loading artists from {ARTISTS_JSON}...")
        with open(ARTISTS_JSON, 'r') as f:
            artists = json.load(f)
            for artist in artists:
                cursor.execute("""
                    INSERT OR REPLACE INTO artists (
                        id, name, image, popularity, followers, genres, 
                        external_url, href, uri, raw_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, (
                    artist.get('id'),
                    artist.get('name'),
                    artist.get('image'),
                    artist.get('popularity'),
                    artist.get('followers'),
                    json.dumps(artist.get('genres')) if isinstance(artist.get('genres'), list) else artist.get('genres'),
                    artist.get('external_url'),
                    artist.get('href'),
                    artist.get('uri'),
                    artist.get('raw_json')
                ))
        print(f"Imported {len(artists)} artists.")

    # Import History
    if HISTORY_JSON.exists():
        print(f"Loading history from {HISTORY_JSON}...")
        with open(HISTORY_JSON, 'r') as f:
            history = json.load(f)
            for record in history:
                cursor.execute("""
                    INSERT OR REPLACE INTO play_history (
                        played_at, track_id, track_name, artist_names, 
                        artist_ids, album_name, album_id, album_image, 
                        popularity, duration_ms, raw_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, (
                    record.get('played_at'),
                    record.get('track_id'),
                    record.get('track_name'),
                    record.get('artist_names'),
                    record.get('artist_ids'),
                    record.get('album_name'),
                    record.get('album_id'),
                    record.get('album_image'),
                    record.get('popularity'),
                    record.get('duration_ms'),
                    record.get('raw_json')
                ))
        print(f"Imported {len(history)} history records.")

        # Populate tracks table from history
        print("Populating tracks table from play_history...")
        cursor.execute("""
            INSERT OR IGNORE INTO tracks (
                id, name, artist_names, artist_ids, album_name, 
                album_id, album_image, popularity, duration_ms
            )
            SELECT DISTINCT 
                track_id, track_name, artist_names, artist_ids, 
                album_name, album_id, album_image, popularity, duration_ms
            FROM play_history
            WHERE track_id IS NOT NULL
        """)
        print("Tracks table populated.")
        
        # Import Artist Aliases
        if ALIASES_JSON.exists():
            print(f"Loading artist aliases from {ALIASES_JSON}...")
            with open(ALIASES_JSON, 'r') as f:
                aliases = json.load(f)
                for alias in aliases:
                    cursor.execute("""
                        INSERT OR REPLACE INTO artist_aliases (source_id, canonical_id)
                        VALUES (?, ?)
                    """, (alias.get('source_id'), alias.get('canonical_id')))
            print(f"Imported {len(aliases)} artist aliases.")

    conn.commit()
    conn.close()
    print("Data import complete.")

if __name__ == "__main__":
    backup_db()
    reset_and_init_db()
    import_data()
