"""
Script 07: Fuzzy Enrichment from Playlist Data

This script uses the raw API responses stored in temp/playlist_items.json
to enrich refined/history.json and refined/artists.json.
It performs both exact track ID matching and fuzzy matching by 
artist_name + track_name/album_name.
"""

import json
from typing import Dict, Any, List
from scripts.config import TEMP_DIR, REFINED_DIR
from scripts.output_handler import save_refined_history, save_refined_artists

# Configuration
RAW_DATA_FILE = TEMP_DIR / "playlist_items.json"
HISTORY_FILE = REFINED_DIR / "history.json"
ARTISTS_FILE = REFINED_DIR / "artists.json"

def get_mapping_key(artist: str, track: str) -> str:
    """Creates a normalized key for fuzzy matching."""
    if not artist or not track:
        return ""
    return f"{str(artist).lower().strip()}|{str(track).lower().strip()}"

def main():
    print("=== Fuzzy Enrichment from Playlist Data ===")
    
    if not RAW_DATA_FILE.exists():
        print(f"Error: {RAW_DATA_FILE} not found. Run scripts/06_fetch_playlist_enrichment.py first.")
        return

    # 1. Load Raw Playlist Data
    with open(RAW_DATA_FILE, 'r', encoding='utf-8') as f:
        all_responses = json.load(f)
    
    # Extract track and artist metadata
    id_map: Dict[str, Dict[str, Any]] = {}
    fuzzy_map: Dict[str, Dict[str, Any]] = {}
    artist_metadata: Dict[str, Dict[str, Any]] = {}

    print("Building enrichment maps...")
    for data in all_responses:
        if not isinstance(data, dict):
            continue
            
        items = data.get("items", [])
        for item in items:
            # Handle nested structure: item['track'] OR item['item'] (if nested by another layer)
            track_payload = item.get("track")
            if not isinstance(track_payload, dict):
                # Check for alternative structure seen in debug: item['item']
                track_payload = item.get("item")
                
            if not isinstance(track_payload, dict):
                continue
            
            t_id = track_payload.get("id")
            if not t_id:
                continue
                
            artist_names = track_payload["artists"][0]["name"] if track_payload["artists"] else "Unknown"
            track_name = track_payload.get("name", "Unknown")
            album = track_payload.get("album", {})
            
            meta = {
                "track_id": t_id,
                "album_image": album.get("images")[0]["url"] if album.get("images") else None,
                "duration_ms": track_payload.get("duration_ms"),
                "album_name": album.get("name"),
                "album_id": album.get("id"),
                "artist_ids": ",".join([a["id"] for a in track_payload["artists"] if a.get("id")])
            }
            
            id_map[t_id] = meta
            
            # Fuzzy keys
            fuzzy_key = get_mapping_key(artist_names, track_name)
            if fuzzy_key:
                fuzzy_map[fuzzy_key] = meta
            
            # Artist metadata
            for artist in track_payload["artists"]:
                a_id = artist.get("id")
                if a_id and a_id not in artist_metadata:
                    artist_metadata[a_id] = artist

    print(f"Enrichment map built with {len(id_map)} IDs and {len(fuzzy_map)} fuzzy keys.")
    if not HISTORY_FILE.exists():
        print(f"Error: {HISTORY_FILE} not found.")
        return
        
    with open(HISTORY_FILE, 'r', encoding='utf-8') as f:
        history = json.load(f)
        
    # 3. Load Artists
    if ARTISTS_FILE.exists():
        with open(ARTISTS_FILE, 'r', encoding='utf-8') as f:
            artists = json.load(f)
    else:
        artists = []
        
    artists_by_id = {a["id"]: a for a in artists if a.get("id")}

    # 4. Enrich History
    print("Enriching history...")
    exact_count = 0
    fuzzy_count = 0
    already_complete = 0
    records_updated = 0
    
    for record in history:
        t_id = record.get("track_id")
        artist_name = record.get("artist_names")
        track_name = record.get("track_name")
        
        # Check if record is already sufficiently enriched
        # (Define 'complete' as having album_id and artist_ids and album_image)
        if record.get("album_id") and record.get("artist_ids") and record.get("album_image"):
            already_complete += 1
            continue

        enrich = None
        match_type = None
        
        # Try ID match first
        if t_id and t_id in id_map:
            enrich = id_map[t_id]
            match_type = "exact"
        else:
            # Try fuzzy match
            f_key = get_mapping_key(artist_name, track_name)
            if f_key and f_key in fuzzy_map:
                enrich = fuzzy_map[f_key]
                match_type = "fuzzy"
                
        if enrich:
            updated = False
            # Populate missing fields
            if not record.get("track_id") and enrich.get("track_id"):
                record["track_id"] = enrich["track_id"]
                updated = True
            if not record.get("album_name") and enrich.get("album_name"):
                record["album_name"] = enrich["album_name"]
                updated = True
            if not record.get("album_id") and enrich.get("album_id"):
                record["album_id"] = enrich["album_id"]
                updated = True
            if not record.get("artist_ids") and enrich.get("artist_ids"):
                record["artist_ids"] = enrich["artist_ids"]
                updated = True
            if not record.get("album_image") and enrich.get("album_image"):
                record["album_image"] = enrich["album_image"]
                updated = True
            if (not record.get("duration_ms") or record["duration_ms"] == 0) and enrich.get("duration_ms"):
                record["duration_ms"] = enrich["duration_ms"]
                updated = True
            
            if updated:
                records_updated += 1
                if match_type == "exact":
                    exact_count += 1
                else:
                    fuzzy_count += 1

    # 5. Handle Artist Metadata
    for a_id, a_meta in artist_metadata.items():
        if a_id not in artists_by_id:
            # If our existing artists.json is thin, we can add what we found
            # Note: Spotify playlist items give some artist info but not followers/genres
            # We'll just store the basic info if not present
            artists_by_id[a_id] = a_meta
            
    # 6. Save results
    print(f"Enrichment Complete:")
    print(f"- Records matched via ID: {exact_count}")
    print(f"- Records matched via Fuzzy Name: {fuzzy_count}")
    print(f"- Total records updated: {records_updated}")
    print(f"- Records already complete: {already_complete}")
    
    save_refined_history(history)
    save_refined_artists(list(artists_by_id.values()))
    
    print(f"Saved {len(history)} records to {HISTORY_FILE}")
    print(f"Saved {len(artists_by_id)} artists to {ARTISTS_FILE}")

if __name__ == "__main__":
    main()
