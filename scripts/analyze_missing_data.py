import json
from pathlib import Path

# Paths
ROOT_DIR = Path(__file__).parent.parent
REFINED_HISTORY = ROOT_DIR / "refined" / "history.json"
MISSING_TRACKS = ROOT_DIR / "temp" / "missing_tracks.json"

def main():
    print("=== Missing Data Analysis ===")
    
    # 1. Analyze Refined History
    if not REFINED_HISTORY.exists():
        print(f"Error: {REFINED_HISTORY} not found.")
        return

    with open(REFINED_HISTORY, 'r', encoding='utf-8') as f:
        history = json.load(f)

    total_records = len(history)
    missing_data_records = 0
    unique_missing_songs = set()

    for record in history:
        # Criteria for missing data (from Script 07)
        is_missing = not (record.get("album_id") and record.get("artist_ids") and record.get("album_image"))
        
        if is_missing:
            missing_data_records += 1
            # Track unique songs missing data
            artist = record.get("artist_names", "Unknown")
            track = record.get("track_name", "Unknown")
            unique_missing_songs.add((artist, track))

    print(f"\nRefined History Analysis ({REFINED_HISTORY.name}):")
    print(f"- Total listening records: {total_records}")
    print(f"- Records missing metadata: {missing_data_records} ({(missing_data_records/total_records)*100:.2f}%)")
    print(f"- Unique songs (artist + track) missing metadata: {len(unique_missing_songs)}")

    # 2. Analyze Missing Tracks File
    if MISSING_TRACKS.exists():
        with open(MISSING_TRACKS, 'r', encoding='utf-8') as f:
            missing_tracks = json.load(f)
        print(f"\nMissing Tracks File Analysis ({MISSING_TRACKS.name}):")
        print(f"- Total tracks listed: {len(missing_tracks)}")
    else:
        print(f"\nNote: {MISSING_TRACKS} not found.")

if __name__ == "__main__":
    main()
