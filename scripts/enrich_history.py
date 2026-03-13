#!/usr/bin/env python3
import json
import os
import sys

"""
Spotify Metadata Enrichment Script

Enriches a transformed streaming history file with missing metadata (artist_id, album_image, popularity)
from various source JSON files (top50songs, top50artists, and export files).
"""

def load_json(path):
    if not os.path.exists(path):
        print(f"Warning: File {path} not found.", file=sys.stderr)
        return None
    try:
        with open(path, 'r', encoding='utf-8') as f:
            return json.load(f)
    except Exception as e:
        print(f"Error loading {path}: {e}", file=sys.stderr)
        return None

def build_lookups(songs_data, artists_data, export_data):
    track_lookup = {}
    artist_lookup = {}

    # 1. Process top50songs (Track items)
    if songs_data and "items" in songs_data:
        for item in songs_data["items"]:
            t_id = item.get("id")
            if not t_id: continue
            
            # Metadata from album
            album = item.get("album", {})
            album_image = album.get("images", [{}])[0].get("url")
            
            # Metadata from artists
            artists = item.get("artists", [])
            first_artist_id = artists[0].get("id") if artists else None
            
            track_lookup[t_id] = {
                "artist_id": first_artist_id,
                "album_image": album_image,
                "popularity": item.get("popularity")
            }

    # 2. Process top50artists (Artist items)
    if artists_data and "items" in artists_data:
        for item in artists_data["items"]:
            a_id = item.get("id")
            a_name = item.get("name")
            a_image = item.get("images", [{}])[0].get("url")
            
            if a_name:
                artist_lookup[a_name] = {
                    "artist_id": a_id,
                    "artist_image": a_image
                }

    # 3. Process export data (Play history items)
    if export_data and "play_history" in export_data:
        for item in export_data["play_history"]:
            t_id = item.get("track_id")
            if not t_id: continue
            
            # Update lookup with album_image if we don't have it or prefer this one
            if t_id not in track_lookup:
                track_lookup[t_id] = {}
            
            if item.get("album_image") and not track_lookup[t_id].get("album_image"):
                track_lookup[t_id]["album_image"] = item.get("album_image")
            
            if item.get("popularity") and not track_lookup[t_id].get("popularity"):
                track_lookup[t_id]["popularity"] = item.get("popularity")

    return track_lookup, artist_lookup

def main():
    history_path = "temp_data/transformed_streaming_history.json"
    songs_path = "temp_data/top50songs.json"
    artists_path = "temp_data/top50artists.json"
    export_path = "/home/fran/Descargas/spoty-stats-export-2026-03-09.json"
    output_path = "temp_data/enriched_streaming_history.json"

    print("Loading data...")
    history = load_json(history_path)
    songs = load_json(songs_path)
    artists = load_json(artists_path)
    export = load_json(export_path)

    if not history:
        print("Error: Could not load streaming history.", file=sys.stderr)
        sys.exit(1)

    print("Building lookup tables...")
    track_lookup, artist_lookup = build_lookups(songs, artists, export)

    print("Enriching history...")
    enriched_count = 0
    updates = {
        "artist_id": 0,
        "album_image": 0,
        "popularity": 0
    }

    for record in history:
        t_id = record.get("track_id")
        a_names = record.get("artist_names")
        
        # Try track-based lookup
        t_meta = track_lookup.get(t_id, {})
        
        # Try artist-based lookup (especially for artist_id)
        a_meta = artist_lookup.get(a_names, {})

        modified = False
        
        # 1. Artist ID
        if record.get("artist_id") is None:
            new_id = t_meta.get("artist_id") or a_meta.get("artist_id")
            if new_id:
                record["artist_id"] = new_id
                updates["artist_id"] += 1
                modified = True

        # 2. Album Image
        if record.get("album_image") is None:
            new_image = t_meta.get("album_image")
            if new_image:
                record["album_image"] = new_image
                updates["album_image"] += 1
                modified = True

        # 3. Popularity
        if record.get("popularity") is None:
            new_pop = t_meta.get("popularity")
            if new_pop is not None:
                record["popularity"] = new_pop
                updates["popularity"] += 1
                modified = True

        if modified:
            enriched_count += 1

    print(f"Enrichment Summary:")
    print(f"  Total records: {len(history)}")
    print(f"  Records enriched: {enriched_count}")
    print(f"  Fields updated: {updates}")

    print(f"Saving to {output_path}...")
    with open(output_path, 'w', encoding='utf-8') as f:
        json.dump(history, f, indent=2, ensure_ascii=False)
    
    print("Done!")

if __name__ == "__main__":
    main()
