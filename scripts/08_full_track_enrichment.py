"""
Script 08: Direct Full Track Enrichment

This script fetches full track metadata from the Spotify API for all tracks 
in refined/history.json that are missing essential IDs or popularity.
It uses the track_id already present in most records.
"""

import json
import time
from typing import List, Dict, Any
from scripts.config import TEMP_DIR, REFINED_DIR
from scripts.output_handler import save_refined_history, save_refined_artists
from scripts.spotify_api import SpotifyClient, batch_list

# Configuration
HISTORY_FILE = REFINED_DIR / "history.json"
ARTISTS_FILE = REFINED_DIR / "artists.json"
RAW_DATA_FILE = TEMP_DIR / "full_track_data.json"

def main():
    print("=== Direct Full Track Enrichment ===")
    
    # 1. Load History
    if not HISTORY_FILE.exists():
        print(f"Error: {HISTORY_FILE} not found.")
        return
        
    with open(HISTORY_FILE, 'r', encoding='utf-8') as f:
        history = json.load(f)
        
    # Identifies unique track IDs needing enrichment
    # We enrich ONLY if album_id or artist_ids are missing.
    # Popularity is optional as per user instruction.
    track_ids_to_fetch = set()
    for record in history:
        t_id = record.get("track_id")
        if t_id and (not record.get("album_id") or not record.get("artist_ids")):
            track_ids_to_fetch.add(t_id)
            
    tracks_list = list(track_ids_to_fetch)
    print(f"Found {len(tracks_list)} unique tracks needing enrichment.")
    
    if not tracks_list:
        print("All tracks are already enriched.")
        return

    # 3. Fetch from Spotify API
    client = SpotifyClient()
    all_raw_tracks = []
    enriched_map: Dict[str, Dict[str, Any]] = {}
    
    print(f"Fetching data from Spotify in batches of 50...")
    for i, batch in enumerate(batch_list(tracks_list, 50)):
        print(f"Batch {i+1}: Fetching {len(batch)} tracks...")
        try:
            tracks_data = client.fetch_tracks(batch)
            all_raw_tracks.extend(tracks_data)
            
            for t in tracks_data:
                if t and t.get("id"):
                    enriched_map[t["id"]] = {
                        "track_id": t["id"],
                        "album_image": t["album"]["images"][0]["url"] if t["album"]["images"] else None,
                        "duration_ms": t.get("duration_ms"),
                        "album_name": t["album"]["name"],
                        "album_id": t["album"]["id"],
                        "artist_ids": ",".join([a["id"] for a in t["artists"] if a.get("id")]),
                        "raw_artists": t["artists"] # Keep for artist metadata update
                    }
            
            # Rate limiting as per SPECS.md
            if (i + 1) * 50 < len(tracks_list):
                print("Waiting 3 seconds (rate limiting)...")
                time.sleep(3)
                
        except Exception as e:
            print(f"Error fetching batch {i+1}: {e}")
            continue

    # 4. Save Raw Data
    with open(RAW_DATA_FILE, 'w', encoding='utf-8') as f:
        json.dump(all_raw_tracks, f, indent=2)
    print(f"Raw API responses saved to {RAW_DATA_FILE}")

    # 5. Load Artists
    if ARTISTS_FILE.exists():
        with open(ARTISTS_FILE, 'r', encoding='utf-8') as f:
            artists = json.load(f)
    else:
        artists = []
        
    artists_by_id = {a["id"]: a for a in artists if a.get("id")}

    # 6. Merge Enrichment into History
    print("Merging enriched data...")
    records_updated = 0
    for record in history:
        t_id = record.get("track_id")
        if t_id in enriched_map:
            meta = enriched_map[t_id]
            updated = False
            
            if not record.get("album_name") and meta.get("album_name"):
                record["album_name"] = meta["album_name"]
                updated = True
            if not record.get("album_id") and meta.get("album_id"):
                record["album_id"] = meta["album_id"]
                updated = True
            if not record.get("artist_ids") and meta.get("artist_ids"):
                record["artist_ids"] = meta["artist_ids"]
                updated = True
            if not record.get("album_image") and meta.get("album_image"):
                record["album_image"] = meta["album_image"]
                updated = True
            if (not record.get("duration_ms") or record["duration_ms"] == 0) and meta.get("duration_ms"):
                record["duration_ms"] = meta["duration_ms"]
                updated = True
                
            if updated:
                records_updated += 1
            
            # Update Artist metadata if we have it
            for a_meta in meta.get("raw_artists", []):
                a_id = a_meta.get("id")
                if a_id and a_id not in artists_by_id:
                    artists_by_id[a_id] = a_meta

    # 7. Save results
    print(f"Enrichment Complete:")
    print(f"- Total records updated: {records_updated}")
    
    save_refined_history(history)
    save_refined_artists(list(artists_by_id.values()))
    
    print(f"Saved {len(history)} records to {HISTORY_FILE}")
    print(f"Saved {len(artists_by_id)} artists to {ARTISTS_FILE}")

if __name__ == "__main__":
    main()
