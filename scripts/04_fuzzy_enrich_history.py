"""
Script 04: Fuzzy Enrichment by Artist/Album

This script scans refined/history.json and attempts to backfill missing IDs and
metadata by finding other records in the history that share the same artist_names
and album_name but have complete metadata.
"""

import json
from typing import List, Dict, Any
from scripts.config import REFINED_DIR

def main():
    """Main logic to fuzzy enrich history using internal matches."""
    history_path = REFINED_DIR / "history.json"
    
    if not history_path.exists():
        print(f"Error: {history_path} not found. Run previous scripts first.")
        return
        
    print(f"Reading history from {history_path}...")
    with open(history_path, "r", encoding="utf-8") as f:
        history = json.load(f)
        
    # 1. Build Donor Maps
    track_id_donor: Dict[str, Dict[str, Any]] = {}
    artist_track_donor: Dict[tuple, Dict[str, Any]] = {}
    artist_album_donor: Dict[tuple, Dict[str, Any]] = {}
    global_artist_donor: Dict[str, str] = {} # artist_name -> artist_ids

    print("Building donor maps...")
    for record in history:
        t_id = record.get("track_id")
        a_names = record.get("artist_names")
        alb_name = record.get("album_name")
        t_name = record.get("track_name")
        
        has_essential = record.get("artist_ids") and record.get("album_id")
        
        # Track ID donor
        if t_id and has_essential and t_id not in track_id_donor:
            track_id_donor[t_id] = {
                "artist_ids": record["artist_ids"],
                "album_id": record["album_id"],
                "album_image": record.get("album_image"),
                "album_name": record.get("album_name")
            }
            
        # Artist + Track Name donor
        if a_names and t_name and has_essential:
            key = (a_names.lower().strip(), t_name.lower().strip())
            if key not in artist_track_donor:
                artist_track_donor[key] = {
                    "track_id": t_id,
                    "artist_ids": record["artist_ids"],
                    "album_id": record["album_id"],
                    "album_image": record.get("album_image"),
                    "album_name": record.get("album_name")
                }

        # Artist + Album donor
        if a_names and alb_name and has_essential:
            key = (a_names.lower().strip(), alb_name.lower().strip())
            if key not in artist_album_donor:
                artist_album_donor[key] = {
                    "artist_ids": record["artist_ids"],
                    "album_id": record["album_id"],
                    "album_image": record.get("album_image")
                }
        
        # Global Artist donor (just for artist_ids)
        if a_names and record.get("artist_ids"):
            key = a_names.lower().strip()
            if key not in global_artist_donor:
                global_artist_donor[key] = record["artist_ids"]

    # 2. Enrich history
    print("Applying multi-level fuzzy enrichment...")
    exact_fixed = 0
    art_track_fixed = 0
    art_album_fixed = 0
    global_art_fixed = 0
    
    for record in history:
        t_id = record.get("track_id")
        a_names = record.get("artist_names")
        alb_name = record.get("album_name")
        t_name = record.get("track_name")
        
        modified = False
        
        # Level 1: Track ID match
        if t_id and t_id in track_id_donor:
            donor = track_id_donor[t_id]
            for field in ["artist_ids", "album_id", "album_image", "album_name"]:
                if not record.get(field) and donor.get(field):
                    record[field] = donor[field]
                    modified = True
            if modified: exact_fixed += 1

        # Level 2: Artist + Track Name match
        if not (record.get("artist_ids") and record.get("album_id")):
            if a_names and t_name:
                key = (a_names.lower().strip(), t_name.lower().strip())
                if key in artist_track_donor:
                    donor = artist_track_donor[key]
                    for field in ["track_id", "artist_ids", "album_id", "album_image", "album_name"]:
                        if not record.get(field) and donor.get(field):
                            record[field] = donor[field]
                            modified = True
                    if modified: art_track_fixed += 1

        # Level 3: Artist + Album Name match
        if not (record.get("artist_ids") and record.get("album_id")):
            if a_names and alb_name:
                key = (a_names.lower().strip(), alb_name.lower().strip())
                if key in artist_album_donor:
                    donor = artist_album_donor[key]
                    for field in ["artist_ids", "album_id", "album_image"]:
                        if not record.get(field) and donor.get(field):
                            record[field] = donor[field]
                            modified = True
                    if modified: art_album_fixed += 1

        # Level 4: Global Artist match (artist_ids only)
        if not record.get("artist_ids") and a_names:
            key = a_names.lower().strip()
            if key in global_artist_donor:
                record["artist_ids"] = global_artist_donor[key]
                global_art_fixed += 1
                modified = True

    print(f"Enrichment complete:")
    print(f"- Fixed via exact Track ID: {exact_fixed}")
    print(f"- Fixed via Artist + Track: {art_track_fixed}")
    print(f"- Fixed via Artist + Album: {art_album_fixed}")
    print(f"- Fixed via Global Artist: {global_art_fixed}")

    # 3. Save result
    with open(history_path, "w", encoding="utf-8") as f:
        json.dump(history, f, indent=2, ensure_ascii=False)
        
    print(f"Updated history saved to {history_path}")

if __name__ == "__main__":
    main()
