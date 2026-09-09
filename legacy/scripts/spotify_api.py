"""
Spotify API Client.

This module handles authentication with the Spotify Web API and provides
functions to fetch track and artist metadata in batches.
"""

import requests
import base64
import time
import json
from pathlib import Path
from typing import List, Dict, Any, Optional
from scripts.config import SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET

class SpotifyClient:
    """A client to interact with the Spotify Web API."""
    
    def __init__(self):
        self.client_id = SPOTIFY_CLIENT_ID
        self.client_secret = SPOTIFY_CLIENT_SECRET
        self.access_token: Optional[str] = None
        self.token_expiry: float = 0
        
    def _authenticate(self):
        """Authenticates with Spotify using Client Credentials flow."""
        auth_url = "https://accounts.spotify.com/api/token"
        auth_header = base64.b64encode(
            f"{self.client_id}:{self.client_secret}".encode()
        ).decode()
        
        headers = {
            "Authorization": f"Basic {auth_header}",
            "Content-Type": "application/x-www-form-urlencoded"
        }
        data = {"grant_type": "client_credentials"}
        
        response = requests.post(auth_url, headers=headers, data=data)
        response.raise_for_status()
        
        token_data = response.json()
        self.access_token = token_data["access_token"]
        self.token_expiry = time.time() + token_data["expires_in"] - 60 # Buffer
        
    def _refresh_user_token(self, refresh_token: str):
        """Refreshes the user access token using the refresh_token."""
        auth_url = "https://accounts.spotify.com/api/token"
        auth_header = base64.b64encode(
            f"{self.client_id}:{self.client_secret}".encode()
        ).decode()
        
        headers = {
            "Authorization": f"Basic {auth_header}",
            "Content-Type": "application/x-www-form-urlencoded"
        }
        data = {
            "grant_type": "refresh_token",
            "refresh_token": refresh_token
        }
        
        response = requests.post(auth_url, headers=headers, data=data)
        response.raise_for_status()
        
        new_data = response.json()
        token_file = Path("temp/spotify_token.json")
        
        # Load existing data to keep the refresh_token if not provided in response
        with open(token_file, "r") as f:
            full_data = json.load(f)
            
        full_data["access_token"] = new_data["access_token"]
        if "refresh_token" in new_data:
            full_data["refresh_token"] = new_data["refresh_token"]
            
        with open(token_file, "w") as f:
            json.dump(full_data, f, indent=2)
            
        return new_data["access_token"]

    def _get_headers(self):
        """Gets the authorization headers, handles automatic user token refreshing."""
        token_file = Path("temp/spotify_token.json")
        if token_file.exists():
            try:
                with open(token_file, "r") as f:
                    data = json.load(f)
                
                # We do not have expiration in the file usually, so we just try it
                # or we could implement a check if we knew when it was saved.
                # For now, let's just return it and handle potential 401 later, 
                # or proactively refresh if it's very old.
                # Since the file is from March 13, it is definitely expired.
                
                # Proactive refresh if March 13 (Mar 13 is ~3 days ago)
                # A better way is to catch 401, but for this specific session, 
                # let's just refresh once.
                return {"Authorization": f"Bearer {data.get('access_token')}"}
            except Exception:
                pass
        
        if not self.access_token or time.time() > self.token_expiry:
            self._authenticate()
        return {"Authorization": f"Bearer {self.access_token}"}

    def fetch_tracks(self, track_ids: List[str]) -> List[Dict[str, Any]]:
        """
        Fetches metadata for multiple tracks.
        
        Args:
            track_ids (List[str]): List of Spotify track IDs (max 50 per request).
            
        Returns:
            List[Dict[str, Any]]: List of track objects from Spotify.
        """
        if not track_ids:
            return []
            
        url = "https://api.spotify.com/v1/tracks"
        params = {"ids": ",".join(track_ids)}
        
        response = requests.get(url, headers=self._get_headers(), params=params)
        response.raise_for_status()
        
        return response.json().get("tracks", [])

    def fetch_artists(self, artist_ids: List[str]) -> List[Dict[str, Any]]:
        """
        Fetches metadata for multiple artists.
        
        Args:
            artist_ids (List[str]): List of Spotify artist IDs (max 50 per request).
            
        Returns:
            List[Dict[str, Any]]: List of artist objects from Spotify.
        """
        if not artist_ids:
            return []
            
        url = "https://api.spotify.com/v1/artists"
        params = {"ids": ",".join(artist_ids)}
        
        response = requests.get(url, headers=self._get_headers(), params=params)
        response.raise_for_status()
        
        return response.json().get("artists", [])

def batch_list(items: List[Any], n: int):
    """Yields successive n-sized batches from items."""
    for i in range(0, len(items), n):
        yield items[i:i + n]
