import sqlite3
import requests
import time
import sys
import os

# Configuration
DB_PATH = "data/spoty.db"
BATCH_SIZE = 50
TPS_LIMIT = 3 # Transactions per second (Spotify limit safe)
DELAY = 1.0 / TPS_LIMIT

def get_missing_tracks(cursor):
    """Fetch track IDs that need enrichment."""
    # We target tracks missing popularity or album_image or artist_ids
    # excluding local tracks
    query = """
    SELECT id FROM tracks 
    WHERE (popularity IS NULL OR album_image IS NULL OR artist_ids IS NULL)
    AND id NOT LIKE 'local:%';
    """
    cursor.execute(query)
    return [row[0] for row in cursor.fetchall()]

def enrich_batch(track_ids, access_token):
    """Fetch metadata for a batch of track IDs from Spotify."""
    ids_str = ",".join(track_ids)
    url = f"https://api.spotify.com/v1/tracks?ids={ids_str}"
    headers = {"Authorization": f"Bearer {access_token}"}
    
    while True:
        response = requests.get(url, headers=headers)
        
        if response.status_code == 200:
            return response.json().get('tracks', [])
        elif response.status_code == 429:
            retry_after = int(response.headers.get("Retry-After", 5))
            print(f"Rate limited. Waiting {retry_after} seconds...")
            time.sleep(retry_after)
        else:
            print(f"Error {response.status_code}: {response.text}")
            return []

def update_tracks(db, tracks_data):
    """Update the tracks table with enriched metadata."""
    cursor = db.cursor()
    for track in tracks_data:
        if not track:
            continue
            
        track_id = track['id']
        popularity = track.get('popularity')
        duration_ms = track.get('duration_ms')
        
        # Get first high-res image
        album_image = None
        if track.get('album', {}).get('images'):
            album_image = track['album']['images'][0]['url']
            
        # Join artist IDs and names
        artist_ids = ", ".join([a['id'] for a in track.get('artists', [])])
        artist_names = ", ".join([a['name'] for a in track.get('artists', [])])
        
        cursor.execute("""
            UPDATE tracks SET 
                popularity = ?, 
                duration_ms = ?, 
                album_image = ?, 
                artist_ids = ?, 
                artist_names = ?
            WHERE id = ?
        """, (popularity, duration_ms, album_image, artist_ids, artist_names, track_id))
    
    db.commit()

def main():
    if len(sys.argv) < 2:
        print("Usage: python scripts/enrich_metadata.py <SPOTIFY_ACCESS_TOKEN>")
        sys.exit(1)
        
    token = sys.argv[1]
    
    if not os.path.exists(DB_PATH):
        print(f"Database not found at {DB_PATH}")
        sys.exit(1)
        
    db = sqlite3.connect(DB_PATH)
    cursor = db.cursor()
    
    missing_ids = get_missing_tracks(cursor)
    total = len(missing_ids)
    print(f"Found {total} tracks needing enrichment.")
    
    processed = 0
    for i in range(0, total, BATCH_SIZE):
        batch = missing_ids[i:i + BATCH_SIZE]
        print(f"Processing batch {i//BATCH_SIZE + 1}/{(total + BATCH_SIZE - 1)//BATCH_SIZE} ({len(batch)} tracks)...")
        
        enriched_data = enrich_batch(batch, token)
        if enriched_data:
            update_tracks(db, enriched_data)
            processed += len(enriched_data)
            
        print(f"Progress: {processed}/{total} tracks enriched.")
        time.sleep(DELAY) # Rate limit respect
        
    db.close()
    print("Enrichment complete!")

if __name__ == "__main__":
    main()
