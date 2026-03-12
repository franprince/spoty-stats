import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const DATA_DIR = '/home/fran/spoty-stats/temp_data';
const CHUNKS_DIR = join(DATA_DIR, 'api_chunks');
const CACHE_FILE = join(DATA_DIR, 'spotify_metadata_cache.json');
const CLIENT_ID = 'b72dc546c92f4411afdfd08640296b9e';
const CLIENT_SECRET = '3e9ba8c8b41b46e48137640f675d48e7';

interface TrackGap {
  artist: string;
  track: string;
}

interface CachedMetadata {
  track_id: string;
  album_image: string | null;
  popularity: number | null;
  duration_ms: number;
}

async function getAccessToken() {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Authorization': 'Basic ' + Buffer.from(CLIENT_ID + ':' + CLIENT_SECRET).toString('base64'),
    },
    body: 'grant_type=client_credentials',
  });
  const data = await res.json();
  return data.access_token;
}

async function searchTrack(token: string, artist: string, track: string): Promise<CachedMetadata | null> {
  const query = `track:"${track}" artist:"${artist}"`;
  const url = `https://api.spotify.com/v1/search?q=${encodeURIComponent(query)}&type=track&limit=1`;
  
  const res = await fetch(url, {
    headers: { 'Authorization': `Bearer ${token}` }
  });

  if (res.status === 429) {
    const retryAfter = res.headers.get('Retry-After');
    const wait = retryAfter ? parseInt(retryAfter) * 1000 : 5000;
    console.warn(`Rate limited. Waiting ${wait}ms...`);
    await new Promise(r => setTimeout(r, wait));
    return searchTrack(token, artist, track);
  }

  if (!res.ok) {
    console.error(`Search failed for ${artist} - ${track}: ${res.status}`);
    return null;
  }

  const data = await res.json();
  const found = data.tracks.items[0];
  if (!found) return null;

  return {
    track_id: found.id,
    album_image: found.album?.images?.[0]?.url || null,
    popularity: found.popularity,
    duration_ms: found.duration_ms
  };
}

async function run() {
  console.log('Starting API Recovery Process...');
  
  const cache: Record<string, CachedMetadata> = existsSync(CACHE_FILE) 
    ? JSON.parse(readFileSync(CACHE_FILE, 'utf-8')) 
    : {};

  const token = await getAccessToken();
  const chunkFiles = readdirSync(CHUNKS_DIR).filter(f => f.endsWith('.json')).sort();

  for (const file of chunkFiles) {
    console.log(`\nProcessing ${file}...`);
    const gaps: TrackGap[] = JSON.parse(readFileSync(join(CHUNKS_DIR, file), 'utf-8'));
    let recoveredCount = 0;

    for (const gap of gaps) {
      const cacheKey = `${gap.artist}|${gap.track}`;
      if (cache[cacheKey]) continue;

      process.stdout.write(`Searching: ${gap.artist} - ${gap.track} ... `);
      
      const metadata = await searchTrack(token, gap.artist, gap.track);
      if (metadata) {
        cache[cacheKey] = metadata;
        recoveredCount++;
        console.log('✅ Found!');
      } else {
        console.log('❌ Not found');
      }

      // Respect rate limit: 1 request per second
      await new Promise(r => setTimeout(r, 1000));
    }

    console.log(`Finished ${file}. Recovered ${recoveredCount} new tracks.`);
    writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2));
  }

  console.log('\nAll chunks processed. Metadata cache updated.');
}

run().catch(console.error);
