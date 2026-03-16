"""
Script 02: Enrich Data

This script reads the filtered history, fetches missing metadata from the
Spotify API, and prepares the final datasets.
"""

import json
import time
from typing import List, Dict, Any, Set
from scripts.config import TEMP_DIR
from scripts.spotify_api import SpotifyClient, batch_list
from scripts.output_handler import save_refined_history, save_refined_artists
from scripts.filters import is_completed

def main():
    """Main execution logic for enriching data."""
    print("Starting data enrichment...")
    
    input_path = TEMP_DIR / "filtered_history.json"
    if not input_path.exists():
        print(f"Error: {input_path} not found. Run 01_filter_history.py first.")
        return
        
    with open(input_path, 'r', encoding='utf-8') as f:
        history = json.load(f)
        
    print(f"Loaded {len(history)} filtered records.")
    
    spotify = SpotifyClient()
    
    # 1. Collect unique IDs
    unique_track_ids: Set[str] = {item["track_id"] for item in history if item["track_id"]}
    unique_artist_ids: Set[str] = {item["artist_ids"] for item in history if item["artist_ids"]}
    
    print(f"Unique tracks to enrich: {len(unique_track_ids)}")
    print(f"Unique artists to enrich: {len(unique_artist_ids)}")
    
    # 2. Fetch Track Metadata
    track_metadata: Dict[str, Dict[str, Any]] = {}
    print(f"Fetching metadata for {len(unique_track_ids)} tracks...")
    for batch in batch_list(list(unique_track_ids), 50):
        try:
            results = spotify.fetch_tracks(batch)
            for track in results:
                if track:
                    track_metadata[track["id"]] = {
                        "album_image": track["album"]["images"][0]["url"] if track["album"]["images"] else None,
                        "duration_ms": track.get("duration_ms"),
                        "album_name": track["album"]["name"],
                        "album_id": track["album"]["id"]
                    }
            # Rate limiting buffer
            time.sleep(0.1)
        except Exception as e:
            print(f"Error fetching track batch: {e}")

    # 3. Fetch Artist Metadata
    artist_metadata: Dict[str, Dict[str, Any]] = {}
    print(f"Fetching metadata for {len(unique_artist_ids)} artists...")
    for batch in batch_list(list(unique_artist_ids), 50):
        try:
            results = spotify.fetch_artists(batch)
            for artist in results:
                if artist:
                    artist_metadata[artist["id"]] = artist
            time.sleep(0.1)
        except Exception as e:
            print(f"Error fetching artist batch: {e}")

    # 4. Final Filtering and Mapping
    final_history: List[Dict[str, Any]] = []
    
    # Re-apply strict 90% filtering if we just got the duration now
    # Note: 01_filter_history already applied it if it had the duration from a trackdone.
    # We do a final pass here.
    
    for item in history:
        t_id = item["track_id"]
        meta = track_metadata.get(t_id)
        
        if not meta:
            continue
            
        # Refined completion check with API duration
        if not is_completed(item, meta["duration_ms"]):
            continue
            
        final_history.append({
            "played_at": item["ts"],
            "track_id": t_id,
            "track_name": item["track_name"],
            "artist_names": item["artist_name"],
            "album_image": meta["album_image"],
            "duration_ms": meta["duration_ms"],
            "album_name": meta["album_name"],
            "album_id": meta["album_id"],
            "artist_ids": item["artist_ids"]
        })

    # 5. Save Results
    save_refined_history(final_history)
    save_refined_artists(list(artist_metadata.values()))
    
    print("Enrichment complete!")
    print(f"Final history count: {len(final_history)}")
    print(f"Final artists count: {len(artist_metadata)}")

if __name__ == "__main__":
    main()
