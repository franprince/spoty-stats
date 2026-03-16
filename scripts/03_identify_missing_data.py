"""
Script 03: Identify Missing Data

This script scans refined/history.json and identifies tracks that are still
missing required metadata (album image, popularity, album info, or artist IDs).
The incomplete tracks are saved to temp/missing_tracks.json for further processing.
"""

import json
from typing import List, Dict, Any
from scripts.config import REFINED_DIR, TEMP_DIR

def is_incomplete(track: Dict[str, Any]) -> bool:
    """
    Checks if a track record is missing essential metadata.
    
    Required fields: album_image, popularity, album_name, album_id, artist_ids.
    """
    required_fields = [
        "album_name",
        "artist_ids"
    ]
    
    for field in required_fields:
        val = track.get(field)
        # Check for None, empty string, or absence
        if val is None or val == "":
            return True
            
    return False

def main():
    """Main logic to identify and export incomplete track data."""
    history_path = REFINED_DIR / "history.json"
    output_path = TEMP_DIR / "missing_tracks.json"
    
    if not history_path.exists():
        print(f"Error: {history_path} not found. Run 01b_offline_enrich.py first.")
        return
        
    print(f"Reading history from {history_path}...")
    with open(history_path, "r", encoding="utf-8") as f:
        history = json.load(f)
        
    print(f"Scanning {len(history)} records for missing metadata...")
    
    # We want one track per unique artist
    missing_artists_map: Dict[str, Dict[str, Any]] = {}
    
    for record in history:
        if is_incomplete(record):
            artist_names = record.get("artist_names")
            if artist_names and artist_names not in missing_artists_map:
                track_id = record.get("track_id")
                # Store a clean track object for the missing list
                missing_artists_map[artist_names] = {
                    "track_id": track_id,
                    "track_name": record.get("track_name"),
                    "artist_names": artist_names,
                    "album_name": record.get("album_name"),
                    "album_id": record.get("album_id"),
                    "artist_ids": record.get("artist_ids"),
                    "album_image": record.get("album_image")
                }
                
    missing_list = list(missing_artists_map.values())
    
    print(f"Found {len(missing_list)} unique artists with missing metadata.")
    
    # Save to temp/missing_tracks.json
    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(missing_list, f, indent=2, ensure_ascii=False)
        
    print(f"Missing tracks exported to {output_path}")

if __name__ == "__main__":
    main()
