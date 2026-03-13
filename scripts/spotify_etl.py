#!/usr/bin/env python3
import json
import argparse
import sys
import os

"""
Spotify Extended Streaming History ETL Script

This script transforms Spotify 'Endsong' (Extended Streaming History) JSON files
into a target database schema, filtering out podcasts, audiobooks, and skipped tracks.

Target Schema:
{
  "played_at": "ISO timestamp",
  "track_id": "Spotify Track ID",
  "track_name": "Track Name",
  "album_name": "Album Name",
  "artist_id": null,
  "artist_names": "Artist Name",
  "album_image": null,
  "popularity": null,
  "duration_ms": int
}
"""

def extract_track_id(uri):
    """Extracts the track ID from a Spotify URI (e.g., spotify:track:ID)."""
    if not uri or not isinstance(uri, str):
        return None
    if uri.startswith("spotify:track:"):
        return uri.split(":")[-1]
    return uri

def is_music_track(record):
    """
    Checks if the record is a music track.
    Returns False if any podcast/audiobook fields are present.
    """
    podcast_and_audiobook_fields = [
        "episode_name",
        "spotify_episode_uri",
        "audiobook_title",
        "audiobook_uri",
        "audiobook_chapter_uri"
    ]
    for field in podcast_and_audiobook_fields:
        if record.get(field) is not None:
            return False
    return True

def should_skip(record):
    """
    Determines if a track should be skipped based on:
    - User skipped it (skipped == True)
    - Played for less than 30 seconds (ms_played < 30000)
    """
    if record.get("skipped") is True:
        return True
    
    ms_played = record.get("ms_played", 0)
    if ms_played is not None and ms_played < 30000:
        return True
        
    return False

def transform_record(record):
    """Transforms a raw Spotify record into the target schema."""
    # 1. Validation & Filtering
    if not is_music_track(record):
        return None
        
    if should_skip(record):
        return None

    # 2. Extract and Map Fields
    try:
        # Extract track_id from URI
        uri = record.get("spotify_track_uri")
        track_id = extract_track_id(uri)
        
        # If no track_id, it might be a malformed music record or local file with no URI
        # We'll allow it if track name and artist name are present, but track_id will be null
        if not track_id and not record.get("master_metadata_track_name"):
            return None

        return {
            "played_at": record.get("ts"),
            "track_id": track_id,
            "track_name": record.get("master_metadata_track_name"),
            "album_name": record.get("master_metadata_album_album_name"),
            "artist_id": None, # Not available in raw history
            "artist_names": record.get("master_metadata_album_artist_name"),
            "album_image": None, # Not available in raw history
            "popularity": None,  # Not available in raw history
            "duration_ms": record.get("ms_played")
        }
    except Exception as e:
        # Log to stderr and skip malformed records
        print(f"Error processing record: {e}", file=sys.stderr)
        return None

def main():
    parser = argparse.ArgumentParser(description="Spotify Extended Streaming History ETL Tool")
    parser.add_argument("input", help="Path to the raw JSON file (or directory of JSON files)")
    parser.add_argument("-o", "--output", help="Path to output JSON file (default: stdout)")
    parser.add_argument("--sql", action="store_true", help="Output SQL INSERT statements instead of JSON")
    parser.add_argument("--table", default="play_history", help="Table name for SQL output (default: play_history)")
    
    args = parser.parse_args()

    input_path = args.input
    if not os.path.exists(input_path):
        print(f"Error: Path '{input_path}' does not exist.", file=sys.stderr)
        sys.exit(1)

    # Collect files if a directory is provided
    files_to_process = []
    if os.path.isdir(input_path):
        for f in os.listdir(input_path):
            if f.endswith(".json"):
                files_to_process.append(os.path.join(input_path, f))
    else:
        files_to_process.append(input_path)

    transformed_data = []
    total_processed = 0
    total_skipped = 0

    print(f"Processing {len(files_to_process)} files...", file=sys.stderr)

    for file_path in files_to_process:
        try:
            with open(file_path, 'r', encoding='utf-8') as f:
                data = json.load(f)
                
                # Input can be a single object or a list of objects
                if isinstance(data, dict):
                    data = [data]
                
                for raw_record in data:
                    total_processed += 1
                    transformed = transform_record(raw_record)
                    if transformed:
                        transformed_data.append(transformed)
                    else:
                        total_skipped += 1
        except Exception as e:
            print(f"Error reading {file_path}: {e}", file=sys.stderr)

    print(f"ETL Complete. Total: {total_processed}, Saved: {len(transformed_data)}, Skipped: {total_skipped}", file=sys.stderr)

    # Output results
    if args.sql:
        output_buffer = []
        for row in transformed_data:
            cols = ", ".join(row.keys())
            # Basic escaping for single quotes in strings
            vals = []
            for v in row.values():
                if v is None:
                    vals.append("NULL")
                elif isinstance(v, str):
                    escaped = v.replace("'", "''")
                    vals.append(f"'{escaped}'")
                else:
                    vals.append(str(v))
            
            vals_str = ", ".join(vals)
            output_buffer.append(f"INSERT INTO {args.table} ({cols}) VALUES ({vals_str});")
        
        output_content = "\n".join(output_buffer)
    else:
        output_content = json.dumps(transformed_data, indent=2, ensure_ascii=False)

    if args.output:
        with open(args.output, 'w', encoding='utf-8') as f:
            f.write(output_content)
        print(f"Output saved to {args.output}", file=sys.stderr)
    else:
        print(output_content)

if __name__ == "__main__":
    main()
