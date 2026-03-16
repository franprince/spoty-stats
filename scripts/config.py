"""
Configuration module for loading environment variables.

This module loads the Spotify API credentials from the .env.local file
and provides them as constants for use in other scripts.
"""

import os
from pathlib import Path

# Path to the .env.local file in the project root
ENV_PATH = Path(__file__).parent.parent / ".env.local"

def load_env_manually(path: Path):
    """Simple parser for .env files."""
    if not path.exists():
        return
    with open(path, 'r') as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith('#'):
                continue
            if '=' in line:
                key, value = line.split('=', 1)
                os.environ[key.strip()] = value.strip()

# Load environment variables
load_env_manually(ENV_PATH)

# Spotify API Credentials
SPOTIFY_CLIENT_ID = os.getenv("VITE_SPOTIFY_CLIENT_ID")
SPOTIFY_CLIENT_SECRET = os.getenv("VITE_SPOTIFY_CLIENT_SECRET")

# Validate credentials
if not SPOTIFY_CLIENT_ID or not SPOTIFY_CLIENT_SECRET:
    raise ValueError(
        "Missing Spotify credentials. Please ensure VITE_SPOTIFY_CLIENT_ID "
        "and VITE_SPOTIFY_CLIENT_SECRET are set in .env.local"
    )

# Directory Paths
ROOT_DIR = Path(__file__).parent.parent
ORIGINAL_HISTORY_DIR = ROOT_DIR / "original_history"
TEMP_DIR = ROOT_DIR / "temp"
REFINED_DIR = ROOT_DIR / "refined"

# Ensure directories exist
TEMP_DIR.mkdir(exist_ok=True)
REFINED_DIR.mkdir(exist_ok=True)
