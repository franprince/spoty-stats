import os
import json
import requests
import base64
import urllib.parse
import webbrowser
from http.server import HTTPServer, BaseHTTPRequestHandler
from scripts.config import SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET, TEMP_DIR

# Common redirect URI for local scripts
PORT = 3000
REDIRECT_URI = f"http://127.0.0.1:{PORT}/callback"
SCOPE = "playlist-modify-public playlist-modify-private"
TOKEN_FILE = TEMP_DIR / "spotify_token.json"

class CallbackHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-type', 'text/html')
        self.end_headers()
        
        parsed_url = urllib.parse.urlparse(self.path)
        query = urllib.parse.parse_qs(parsed_url.query)
        code = query.get("code", [None])[0]
        
        if code:
            self.server.code = code
            self.wfile.write(b"<h1>Authentication Successful!</h1><p>You can close this window now.</p>")
        else:
            error = query.get("error", ["Unknown error"])[0]
            self.wfile.write(f"<h1>Authentication Failed</h1><p>Error: {error}</p>".encode())

    def log_message(self, format, *args):
        # Suppress logging to keep console clean
        return

def get_auth_url() -> str:
    """Generates the Spotify authorization URL."""
    params = {
        "client_id": SPOTIFY_CLIENT_ID,
        "response_type": "code",
        "redirect_uri": REDIRECT_URI,
        "scope": SCOPE,
        "show_dialog": "true"
    }
    query_string = urllib.parse.urlencode(params)
    return f"https://accounts.spotify.com/authorize?{query_string}"

def exchange_code(code: str) -> dict:
    """Exchanges an authorization code for an access token."""
    auth_url = "https://accounts.spotify.com/api/token"
    auth_header = base64.b64encode(
        f"{SPOTIFY_CLIENT_ID}:{SPOTIFY_CLIENT_SECRET}".encode()
    ).decode()
    
    headers = {
        "Authorization": f"Basic {auth_header}",
        "Content-Type": "application/x-www-form-urlencoded"
    }
    data = {
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": REDIRECT_URI
    }
    
    response = requests.post(auth_url, headers=headers, data=data)
    response.raise_for_status()
    return response.json()

def main():
    """Main flow for user-based authentication."""
    print("=== Spotify User Authentication ===")
    
    # Start temporary server
    server = HTTPServer(('127.0.0.1', PORT), CallbackHandler)
    server.code = None
    
    auth_url = get_auth_url()
    print(f"\nPlease authorize here: {auth_url}")
    print("\nStarting local server to catch the callback...")
    
    # Wait for one request
    while not server.code:
        server.handle_request()
        
    # Exchange code
    print("Exchanging code for token...")
    token_data = exchange_code(server.code)
    
    # Save Token
    with open(TOKEN_FILE, "w", encoding="utf-8") as f:
        json.dump(token_data, f, indent=2)
            
    print(f"\nSuccess! Access token saved to {TOKEN_FILE}")

if __name__ == "__main__":
    main()
