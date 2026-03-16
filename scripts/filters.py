"""
Filtering logic for Spotify history records.

This module provides functions to identify music tracks and determine
if a track session meets the completion criteria.
"""

from typing import Dict, Any, Optional

def is_music(record: Dict[str, Any]) -> bool:
    """
    Checks if a record is a music track (not a podcast or audiobook).

    Args:
        record (Dict[str, Any]): The history record.

    Returns:
        bool: True if it's music, False otherwise.
    """
    # Music tracks have master_metadata_track_name and spotify_track_uri
    # and do not have episode or audiobook metadata.
    has_track_info = (
        record.get("master_metadata_track_name") is not None and
        record.get("spotify_track_uri") is not None
    )
    is_not_podcast = record.get("episode_name") is None
    is_not_audiobook = record.get("audiobook_title") is None
    
    return has_track_info and is_not_podcast and is_not_audiobook

def is_completed(record: Dict[str, Any], duration_ms: Optional[int] = None) -> bool:
    """
    Checks if a track meets the completion criteria.

    Criteria:
    1. reason_end is "trackdone"
    2. OR ms_played > 90% of total duration_ms

    Args:
        record (Dict[str, Any]): The history record.
        duration_ms (Optional[int]): Total duration of the track in ms if known.

    Returns:
        bool: True if completed, False otherwise.
    """
    if record.get("reason_end") == "trackdone":
        return True
    
    if duration_ms is not None and duration_ms > 0:
        ms_played = record.get("ms_played", 0)
        return ms_played > (0.9 * duration_ms)
        
    return False
