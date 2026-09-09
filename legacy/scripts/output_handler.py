"""
Output handler for saving refined Spotify data.

This module provides functions to save the final history and artist data
into the refined directory in the required JSON formats.
"""

import json
from pathlib import Path
from typing import List, Dict, Any
from scripts.config import REFINED_DIR

def save_refined_history(data: List[Dict[str, Any]]):
    """
    Saves the refined history to refined/history.json.
    
    Args:
        data (List[Dict[str, Any]]): The refined history data.
    """
    output_path = REFINED_DIR / "history.json"
    with open(output_path, 'w', encoding='utf-8') as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    print(f"Enriched history saved to {output_path}")

def save_refined_artists(data: List[Dict[str, Any]]):
    """
    Saves the unique artists to refined/artists.json.
    
    Args:
        data (List[Dict[str, Any]]): The unique artist data.
    """
    output_path = REFINED_DIR / "artists.json"
    with open(output_path, 'w', encoding='utf-8') as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    print(f"Enriched artists saved to {output_path}")
