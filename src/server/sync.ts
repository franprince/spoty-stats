import { db } from './db';

const SPOTIFY_API = 'https://api.spotify.com/v1';

export async function syncRecentActivity(accessToken: string) {
    console.log('[SYNC] Starting recent activity sync...');

    // Find the most recent registered song's timestamp
    const latestQuery = db.query(`SELECT played_at FROM play_history ORDER BY played_at DESC LIMIT 1`);
    const latest = latestQuery.get() as { played_at: string } | null;

    let currentAfter = latest ? new Date(latest.played_at).getTime() : 0;

    let totalSynced = 0;
    let hasMore = true;

    // Prepare insert statement
    const insertStmt = db.query(`
        INSERT OR IGNORE INTO play_history (played_at, track_id, track_name, artist_names, album_image, popularity, duration_ms)
        VALUES ($played_at, $track_id, $track_name, $artist_names, $album_image, $popularity, $duration_ms)
    `);

    while (hasMore) {
        try {
            console.log(`[SYNC] Fetching history after: ${currentAfter || 'N/A'}`);

            const params = new URLSearchParams({ limit: '50' });
            if (currentAfter > 0) {
                params.append('after', currentAfter.toString());
            }

            const res = await fetch(`${SPOTIFY_API}/me/player/recently-played?${params.toString()}`, {
                headers: { Authorization: `Bearer ${accessToken}` }
            });

            if (res.status === 429) {
                const retryAfter = res.headers.get('Retry-After');
                console.warn(`[SYNC] Rate limited. Waiting ${retryAfter} seconds...`);
                await new Promise(resolve => setTimeout(resolve, (parseInt(retryAfter || '5') + 1) * 1000));
                continue;
            }

            if (!res.ok) {
                console.error(`[SYNC] Spotify API error: ${res.status} ${res.statusText}`);
                break;
            }

            const data = await res.json();
            const items = data.items || [];

            if (items.length === 0) {
                console.log('[SYNC] Reached end of new history (empty response).');
                hasMore = false;
                break;
            }

            db.transaction(() => {
                for (const item of items) {
                    const track = item.track;
                    const artists = track.artists.map((a: any) => a.name).join(', ');
                    const image = track.album.images?.[0]?.url || null;

                    insertStmt.run({
                        $played_at: item.played_at,
                        $track_id: track.id,
                        $track_name: track.name,
                        $artist_names: artists,
                        $album_image: image,
                        $popularity: track.popularity,
                        $duration_ms: track.duration_ms
                    });
                }
            })();

            totalSynced += items.length;

            if (data.cursors && data.cursors.after) {
                currentAfter = parseInt(data.cursors.after);
                // Graceful sleep to avoid slamming the API too hard
                await new Promise(resolve => setTimeout(resolve, 500));
            } else {
                hasMore = false;
            }

        } catch (e) {
            console.error(`[SYNC] Fatal error during sync:`, e);
            hasMore = false;
        }
    }

    console.log(`[SYNC] Complete! Synced ~${totalSynced} new items.`);
    return totalSynced;
}
