import json
from pathlib import Path
from collections import Counter

ROOT_DIR = Path(__file__).parent.parent
REFINED_HISTORY = ROOT_DIR / "refined" / "history.json"

def main():
    if not REFINED_HISTORY.exists():
        return

    with open(REFINED_HISTORY, 'r', encoding='utf-8') as f:
        history = json.load(f)

    missing_fields_stats = Counter()
    missing_by_artist = {}

    for record in history:
        missing = []
        if not record.get("album_id"): missing.append("album_id")
        if not record.get("artist_ids"): missing.append("artist_ids")
        if not record.get("album_image"): missing.append("album_image")
        
        if missing:
            missing_fields_stats.update(missing)
            artist = record.get("artist_names", "Unknown")
            if artist not in missing_by_artist:
                missing_by_artist[artist] = set()
            missing_by_artist[artist].add(record.get("track_name", "Unknown"))

    print("=== Missing Data Statistics ===")
    for field, count in missing_fields_stats.items():
        print(f"Missing {field}: {count}")

    print(f"\nTotal Unique Artists with missing data: {len(missing_by_artist)}")
    
    # Check for "Global Artist Donor" potential
    artist_donor_map = {}
    for record in history:
        if record.get("artist_ids") and record.get("artist_names"):
            artist_donor_map[record["artist_names"]] = record["artist_ids"]
    
    can_be_filled_by_artist = 0
    unique_artists_fillable = set()
    for artist, tracks in missing_by_artist.items():
        if artist in artist_donor_map:
            can_be_filled_by_artist += len(tracks)
            unique_artists_fillable.add(artist)
            
    print(f"\nDonor Opportunities:")
    print(f"- Unique songs missing data that have an artist with KNOWN artist_ids elsewhere: {can_be_filled_by_artist}")
    print(f"- Artists that could provide donor info: {len(unique_artists_fillable)}")

if __name__ == "__main__":
    main()
