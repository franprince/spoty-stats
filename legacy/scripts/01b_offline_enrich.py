"""
Script 01b: Offline Enrichment

This script uses local backup files (temp/play_history.json and temp/artists.json)
to enrich the filtered streaming history without making any external API calls.
"""

import json
from typing import List, Dict, Any, Set
from scripts.config import TEMP_DIR
from scripts.output_handler import save_refined_history, save_refined_artists

def main():
    """Main execution logic for offline enrichment."""
    print("Starting offline enrichment...")
    
    # 1. Load Filtered History
    filtered_path = TEMP_DIR / "filtered_history.json"
    if not filtered_path.exists():
        print(f"Error: {filtered_path} not found. Run 01_filter_history.py first.")
        return
        
    with open(filtered_path, 'r', encoding='utf-8') as f:
        filtered_history = json.load(f)
    print(f"Loaded {len(filtered_history)} filtered records.")

    # 2. Load Local Enrichment Sources
    play_history_path = TEMP_DIR / "play_history.json"
    artists_path = TEMP_DIR / "artists.json"
    
    local_tracks: Dict[str, Dict[str, Any]] = {}
    local_artists: Dict[str, Dict[str, Any]] = {}
    
    if play_history_path.exists():
        with open(play_history_path, 'r', encoding='utf-8') as f:
            data = json.load(f)
            # Map by track_id
            for track in data:
                if track.get("track_id"):
                    local_tracks[track["track_id"]] = track
        print(f"Loaded {len(local_tracks)} tracks from local play_history.json.")
    
    if artists_path.exists():
        with open(artists_path, 'r', encoding='utf-8') as f:
            data = json.load(f)
            # Map by artist id
            for artist in data:
                if artist.get("id"):
                    local_artists[artist["id"]] = artist
        print(f"Loaded {len(local_artists)} artists from local artists.json.")

    # 3. Enrich History and Find Latest Timestamp
    final_history: List[Dict[str, Any]] = []
    unique_artist_ids: Set[str] = set()
    latest_ts = "0000-00-00T00:00:00Z"
    
    for item in filtered_history:
        ts = item["ts"]
        if ts > latest_ts:
            latest_ts = ts
            
        t_id = item["track_id"]
        # Try to find enriched track data
        local_track = local_tracks.get(t_id, {})
        
        # Resolve artist IDs (fallback to local_track if missing in item)
        artist_ids_str = item.get("artist_ids") or local_track.get("artist_ids")
        
        # Merge data following history.json structure
        final_history.append({
            "played_at": ts,
            "track_id": t_id,
            "track_name": item["track_name"],
            "artist_names": item["artist_name"],
            "album_image": local_track.get("album_image"),
            "duration_ms": item["duration_ms"] if item["duration_ms"] else local_track.get("duration_ms"),
            "album_name": item["album_name"],
            "album_id": item["album_id"] or local_track.get("album_id"),
            "artist_ids": artist_ids_str
        })
        
        if artist_ids_str:
            ids = artist_ids_str.split(",")
            for a_id in ids:
                unique_artist_ids.add(a_id.strip())

    print(f"Latest timestamp in filtered history: {latest_ts}")

    # 3.5 Append newer records from play_history.json
    new_records_count = 0
    if play_history_path.exists():
        with open(play_history_path, 'r', encoding='utf-8') as f:
            data = json.load(f)
            for track in data:
                played_at = track.get("played_at")
                if played_at and played_at > latest_ts:
                    # Append strictly newer records
                    final_history.append({
                        "played_at": played_at,
                        "track_id": track.get("track_id"),
                        "track_name": track.get("track_name"),
                        "artist_names": track.get("artist_names"),
                        "album_image": track.get("album_image"),
                        "duration_ms": track.get("duration_ms"),
                        "album_name": track.get("album_name"),
                        "album_id": track.get("album_id"),
                        "artist_ids": track.get("artist_ids")
                    })
                    new_records_count += 1
                    
                    # Track new artist IDs
                    a_ids = track.get("artist_ids")
                    if a_ids:
                        for a_id in a_ids.split(","):
                            unique_artist_ids.add(a_id.strip())
                            
    print(f"Appended {new_records_count} newer records from play_history.json.")

    # 4. Filter and Finalize Artists
    final_artists: List[Dict[str, Any]] = []
    for a_id in unique_artist_ids:
        artist_meta = local_artists.get(a_id)
        if artist_meta:
            final_artists.append(artist_meta)

    # 5. Save Results
    save_refined_history(final_history)
    save_refined_artists(final_artists)
    
    print("Offline enrichment complete!")
    print(f"Final history count: {len(final_history)}")
    print(f"Final artists count: {len(final_artists)}")

if __name__ == "__main__":
    main()
