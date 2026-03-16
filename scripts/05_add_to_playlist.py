"""
Script 05: Add to Playlist

This script reads temp/missing_tracks.json and adds the track URIs to the
Spotify playlist configured in .env.local (MISSING_TRACKS_PLAYLIST).
It uses the user-authorized token from temp/spotify_token.json and enforces
strict rate limiting (3s delay) and batching (100 tracks per request).
"""

import json
import time
import requests
from typing import List, Dict, Any
from scripts.config import TEMP_DIR, ROOT_DIR

# Load Config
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
TOKEN_FILE = TEMP_DIR / "spotify_token.json"
INPUT_FILE = TEMP_DIR / "missing_tracks.json"

def get_access_token():
    if not TOKEN_FILE.exists():
        return None
    with open(TOKEN_FILE, 'r') as f:
        data = json.load(f)
        return data.get("access_token")

def get_user_profile(token: str):
    url = "https://api.spotify.com/v1/me"
    headers = {"Authorization": f"Bearer {token}"}
    response = requests.get(url, headers=headers)
    response.raise_for_status()
    return response.json()

def add_tracks_to_playlist(token: str, playlist_id: str, uris: List[str]):
    url = f"https://api.spotify.com/v1/playlists/{playlist_id}/items"
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json"
    }
    payload = {"uris": uris}
    
    response = requests.post(url, headers=headers, json=payload)
    try:
        response.raise_for_status()
    except requests.exceptions.HTTPError as e:
        print(f"Full Error Response: {response.text}")
        raise e
    return response.json()

def main():
    print("=== Adding Missing Tracks to Playlist ===")
    
    if not PLAYLIST_ID:
        print("Error: MISSING_TRACKS_PLAYLIST not found in .env.local")
        return
        
    token = get_access_token()
    if not token:
        print("Error: No access token found. Run scripts/auth_spotify.py first.")
        return
        
    try:
        user = get_user_profile(token)
        print(f"Authenticated as: {user.get('display_name')} ({user.get('id')})")
    except Exception as e:
        print(f"Error fetching user profile: {e}")
        return

    if not INPUT_FILE.exists():
        print(f"Error: {INPUT_FILE} not found. Run scripts/03_identify_missing_data.py first.")
        return
        
    with open(INPUT_FILE, 'r', encoding='utf-8') as f:
        missing_tracks = json.load(f)
        
    uris = [f"spotify:track:{t['track_id']}" for t in missing_tracks if t.get("track_id")]
    
    print(f"Total URIs to add: {len(uris)}")
    print(f"Target Playlist: {PLAYLIST_ID}")
    
    # 100 tracks per batch
    batch_size = 100
    for i in range(0, len(uris), batch_size):
        batch = uris[i:i + batch_size]
        print(f"Adding batch {i//batch_size + 1} ({len(batch)} tracks)...")
        
        try:
            add_tracks_to_playlist(token, PLAYLIST_ID, batch)
            print(f"Batch {i//batch_size + 1} added successfully.")
        except Exception as e:
            print(f"Error adding batch {i//batch_size + 1}: {e}")
            break
            
        # Strict 3s delay as per specs
        if i + batch_size < len(uris):
            print("Waiting 3 seconds (rate limiting)...")
            time.sleep(3)
            
    print("\nProcess complete!")

if __name__ == "__main__":
    main()
