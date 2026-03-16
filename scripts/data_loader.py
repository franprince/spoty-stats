"""
Utility module for loading raw Spotify history data.

This module provides functions to read JSON files from the original_history directory
and yield records for processing.
"""

import json
from pathlib import Path
from typing import Generator, List, Dict, Any
from scripts.config import ORIGINAL_HISTORY_DIR

def load_history_files() -> Generator[Dict[str, Any], None, None]:
    """
    Reads all JSON files in the original_history directory and yields individual records.

    Yields:
        Dict[str, Any]: A single streaming history record.
    """
    history_files = sorted(ORIGINAL_HISTORY_DIR.glob("Streaming_History_Audio_*.json"))
    
    for file_path in history_files:
        with open(file_path, 'r', encoding='utf-8') as f:
            try:
                data = json.load(f)
                if isinstance(data, list):
                    for record in data:
                        yield record
                else:
                    yield data
            except json.JSONDecodeError as e:
                print(f"Error decoding {file_path}: {e}")

def load_json_file(file_path: Path) -> List[Dict[str, Any]]:
    """
    Loads a single JSON file.

    Args:
        file_path (Path): Path to the JSON file.

    Returns:
        List[Dict[str, Any]]: The parsed JSON data.
    """
    with open(file_path, 'r', encoding='utf-8') as f:
        return json.load(f)
