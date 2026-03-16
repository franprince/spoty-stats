"""
Script 06: Fetch Playlist Enrichment

This script fetches all items from the Spotify playlist, extracts metadata
(album images, popularity, album IDs, artist IDs, etc.), and merges this
information back into refined/history.json and refined/artists.json.
It also saves the raw API responses to temp/playlist_items.json.
"""

import json
import time
import requests
from typing import List, Dict, Any
from scripts.config import TEMP_DIR, REFINED_DIR, ROOT_DIR
from scripts.output_handler import save_refined_history, save_refined_artists

# Configuration
TOKEN_FILE = TEMP_DIR / "spotify_token.json"
HISTORY_FILE = REFINED_DIR / "history.json"
ARTISTS_FILE = REFINED_DIR / "artists.json"
RAW_DATA_FILE = TEMP_DIR / "playlist_items.json"

# Load Playlist ID from .env.local
ENV_PATH = ROOT_DIR / ".env.local"
def get_playlist_id():
    if not ENV_PATH.exists():
        return None
    with open(ENV_PATH, 'r') as f:
        for line in f:
            if line.startswith("MISSING_TRACKS_PLAYLIST="):
                return line.split("=", 1)[1].strip()
    return None

PLAYLIST_ID = get_playlist_id()

def get_access_token():
    if not TOKEN_FILE.exists():
        return None
    with open(TOKEN_FILE, 'r') as f:
        data = json.load(f)
        return data.get("access_token")

def fetch_playlist_items(token: str, playlist_id: str):
    """Fetches all items from a playlist with pagination and saves raw data."""
    all_items = []
    all_responses = []
    url = f"https://api.spotify.com/v1/playlists/{playlist_id}/items"
    headers = {"Authorization": f"Bearer {token}"}
    params = {"limit": 50, "offset": 0}
    
    while url:
        print(f"Requesting: {url} (params: {params})")
        response = requests.get(url, headers=headers, params=params)
        response.raise_for_status()
        
        data = response.json()
        all_responses.append(data)
        all_items.extend(data["items"])
        
        url = data.get("next")
        params = None # URL is fully formed in next
        
        if url:
            print(f"Fetched {len(all_items)} items. Waiting 3 seconds (rate limiting)...")
            time.sleep(3)
            
    # Save EVERYTHING recieved from the API
    with open(RAW_DATA_FILE, 'w', encoding='utf-8') as f:
        json.dump(all_responses, f, indent=2)
    print(f"Raw API responses saved to {RAW_DATA_FILE}")
            
    return all_items

def main():
    print("=== Fetching Enriched Data from Playlist ===")
    
    if not PLAYLIST_ID:
        print("Error: Playlist ID not found in .env.local")
        return
        
    token = get_access_token()
    if not token:
        print("Error: Access token not found. Run scripts/auth_spotify.py first.")
        return
        
    # 1. Fetch from Spotify
    print(f"Fetching items from playlist {PLAYLIST_ID}...")
    try:
        playlist_items = fetch_playlist_items(token, PLAYLIST_ID)
        print(f"Successfully fetched {len(playlist_items)} items.")
    except Exception as e:
        print(f"Error fetching playlist items: {e}")
        return

    if not playlist_items:
        print("No items found in playlist.")
        return

    # Debug: Print first item structure
    print(f"Sample item structure: {json.dumps(playlist_items[0], indent=2)[:500]}...")

    # 2. Extract Metadata
    track_enrichment: Dict[str, Dict[str, Any]] = {}
    artist_metadata: Dict[str, Dict[str, Any]] = {}
    
    for item in playlist_items:
        track = item.get("track")
        if not track:
            continue
            
        t_id = track.get("id")
        if not t_id:
            continue
            
        track_enrichment[t_id] = {
            "album_image": track["album"]["images"][0]["url"] if track["album"]["images"] else None,
            "duration_ms": track.get("duration_ms"),
            "album_name": track["album"]["name"],
            "album_id": track["album"]["id"],
            "artist_ids": ",".join([a["id"] for a in track["artists"] if a.get("id")])
        }
        
        for artist in track["artists"]:
            a_id = artist.get("id")
            if a_id and a_id not in artist_metadata:
                artist_metadata[a_id] = artist

    # 3. Load Existing Data
    if not HISTORY_FILE.exists():
        print(f"Error: {HISTORY_FILE} not found.")
        return
        
    with open(HISTORY_FILE, 'r', encoding='utf-8') as f:
        history = json.load(f)
        
    if not ARTISTS_FILE.exists():
        print(f"Error: {ARTISTS_FILE} not found.")
        return
        
    with open(ARTISTS_FILE, 'r', encoding='utf-8') as f:
        artists = json.load(f)
        
    artists_by_id = {a["id"]: a for a in artists if a.get("id")}

    # 4. Merge Enrichment
    print("Merging enriched data into history...")
    updated_count = 0
    for item in history:
        t_id = item.get("track_id")
        if t_id in track_enrichment:
            meta = track_enrichment[t_id]
            
            # Update missing or null fields
            if not item.get("album_name") and meta.get("album_name"):
                item["album_name"] = meta["album_name"]
            if not item.get("album_id") and meta.get("album_id"):
                item["album_id"] = meta["album_id"]
            if not item.get("artist_ids") and meta.get("artist_ids"):
                item["artist_ids"] = meta["artist_ids"]
            if not item.get("album_image") and meta.get("album_image"):
                item["album_image"] = meta["album_image"]
            if not item.get("duration_ms") or item["duration_ms"] == 0:
                item["duration_ms"] = meta["duration_ms"]
            
            updated_count += 1

    # 5. Handle Artist Metadata
    for a_id, a_meta in artist_metadata.items():
        if a_id not in artists_by_id:
            artists_by_id[a_id] = a_meta
            
    # 6. Save Results
    print(f"Update complete. {updated_count} records potentially enriched.")
    save_refined_history(history)
    save_refined_artists(list(artists_by_id.values()))
    
    print(f"Saved {len(history)} records to {HISTORY_FILE}")
    print(f"Saved {len(artists_by_id)} artists to {ARTISTS_FILE}")

if __name__ == "__main__":
    main()
