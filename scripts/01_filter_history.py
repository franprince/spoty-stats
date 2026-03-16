"""
Script 01: Filter History

This script processes the raw Spotify history files, filters for music tracks,
applies initial completion filtering, and saves the result to a temporary JSON file.
"""

import json
from pathlib import Path
from typing import List, Dict, Any
from scripts.config import TEMP_DIR
from scripts.data_loader import load_history_files
from scripts.filters import is_music, is_completed

def main():
    """
    Main execution logic for filtering history.
    """
    print("Starting history filtering...")
    
    filtered_records: List[Dict[str, Any]] = []
    
    # Track metrics
    total_count = 0
    music_count = 0
    completed_count = 0
    
    # We'll also keep tracks that aren't 'trackdone' but might be 90% 
    # if we don't have the duration yet. 
    # However, for 01, we follow the rule: 
    # trackdone OR (duration_ms exists and > 90%).
    # Since we don't have duration_ms in the raw files (usually),
    # we'll collect durations from trackdone records across ALL history first.
    
    print("Pass 1: Collecting track durations from 'trackdone' records...")
    track_durations: Dict[str, int] = {}
    
    # First pass to build a duration map
    records_cache = []
    for record in load_history_files():
        total_count += 1
        if is_music(record):
            music_count += 1
            track_id = record["spotify_track_uri"]
            if record.get("reason_end") == "trackdone":
                # For trackdone, ms_played is the source of duration_ms per rules
                track_durations[track_id] = record.get("ms_played", 0)
            records_cache.append(record)
    
    print(f"Total records processed: {total_count}")
    print(f"Music records found: {music_count}")
    print(f"Unique tracks with known durations: {len(track_durations)}")
    
    print("Pass 2: Applying filtering criteria...")
    for record in records_cache:
        track_id = record["spotify_track_uri"]
        duration = track_durations.get(track_id)
        
        if is_completed(record, duration):
            completed_count += 1
            # Standardize record for intermediate storage
            filtered_records.append({
                "ts": record["ts"],
                "ms_played": record["ms_played"],
                "track_name": record["master_metadata_track_name"],
                "artist_name": record["master_metadata_album_artist_name"],
                "album_name": record["master_metadata_album_album_name"],
                "track_id": track_id.split(":")[-1], # Strip 'spotify:track:'
                "artist_ids": record.get("spotify_artist_uri", "").split(":")[-1] if record.get("spotify_artist_uri") else None,
                "album_id": record.get("spotify_album_uri", "").split(":")[-1] if record.get("spotify_album_uri") else None,
                "reason_end": record["reason_end"],
                "duration_ms": duration if record.get("reason_end") == "trackdone" else duration
            })

    output_path = TEMP_DIR / "filtered_history.json"
    with open(output_path, 'w', encoding='utf-8') as f:
        json.dump(filtered_records, f, indent=2)
    
    print(f"Filtered records saved to {output_path}")
    print(f"Final Count: {len(filtered_records)} records kept.")

if __name__ == "__main__":
    main()
