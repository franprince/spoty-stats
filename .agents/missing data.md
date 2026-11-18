> **Historical.** This describes the retired pre-2.0 data-refiner pipeline and does not apply to the current app. See `.AGENTS.md` for the active instructions.

## Execution Steps & Logic
1. **Read Refined Data:** Load the JSON array from `refined/history.json`.
2. **Identify Missing Data:** Iterate through the song objects and filter out any tracks that are missing required metadata. A track should be flagged as "missing data" if fields such as `album_name` or `artist_ids` are `null`, empty strings, or completely absent. Note that `album_image`, `popularity`, and `album_id` are optional.
3. **Fuzzy Enrichment:** Create a script to scan the entire history and identify "donor" records (those with full metadata). For any record missing `artist_ids` or `album_id`, attempt to find a match using the exact same `artist_name` and `album_name` combinations. If a match is found, backfill the missing IDs and other metadata.
4. **Save Temporary File:** Export the final list of incomplete track objects (after fuzzy enrichment) to `temp/missing_tracks.json`. **Ensure the list contains only one representative track per unique artist.**
5. **Report:** Output a simple console message indicating the final count of tracks with missing data after both offline and fuzzy enrichment.
6. **Playlist Retrieval:** Fetch all items from the designated Spotify playlist.
    *   **Enforce a 3-second delay** between every API request.
    *   **Save EVERYTHING** received from the API into `temp/playlist_items.json`.
    *   Merge the metadata (album image, popularity, IDs) back into `refined/history.json` and `refined/artists.json`.