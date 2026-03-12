import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const DATA_DIR = '/home/fran/spoty-stats/temp_data';
const HISTORY_FILES = [
  'StreamingHistory_music_0.json',
  'StreamingHistory_music_1.json',
  'StreamingHistory_music_2.json'
];
const LIBRARY_FILE = 'YourLibrary.json';
const EXPORT_FILE = 'spoty-stats-export-2026-03-11(2).json';
const EXPORT_FILE_3 = 'spoty-stats-export-2026-03-11(3).json';
const IMPORTABLE_FILE = 'importable_history.json';
const CACHE_FILE = 'spotify_metadata_cache.json';
const OUTPUT_FILE = 'enriched_lifetime_history.json';
const CHUNKS_DIR = 'api_chunks';
const RESULTS_DIR = 'final_results';

interface StreamingHistoryEntry {
  endTime: string;
  artistName: string;
  trackName: string;
  msPlayed: number;
}

interface LibraryTrack {
  artist: string;
  album: string;
  track: string;
  uri: string;
}

interface ExportEntry {
  played_at: string;
  track_id: string;
  track_name: string;
  artist_names: string;
  album_image: string | null;
  popularity: number | null;
  duration_ms: number | null;
}

interface Metadata {
  track_id?: string;
  album_image?: string | null;
  popularity?: number | null;
  duration_ms_fixed?: number | null;
}

const isSpotifyId = (id: string) => {
  if (!id || id.length !== 22) return false;
  // Authentic Spotify IDs are Base62 and almost never purely hex (0-9a-f)
  // Local hashes in this project are 22-char lowercase hex.
  const isHex = /^[0-9a-f]{22}$/.test(id);
  return !isHex && /^[a-zA-Z0-9]{22}$/.test(id);
};

async function run() {
  console.log('Loading metadata sources...');
  
  const metadataLookup: Record<string, Metadata> = {};
  const durationMap: Record<string, number> = {};

  // 1. Load Library data
  const libraryPath = join(DATA_DIR, LIBRARY_FILE);
  if (existsSync(libraryPath)) {
    const libraryData = JSON.parse(readFileSync(libraryPath, 'utf-8'));
    (libraryData.tracks || []).forEach((t: LibraryTrack) => {
      const key = `${t.artist}|${t.track}`;
      const track_id = t.uri.split(':').pop();
      if (track_id && isSpotifyId(track_id)) {
        if (!metadataLookup[key]) metadataLookup[key] = {};
        metadataLookup[key].track_id = track_id;
      }
    });
  }

  // 2. Load Export data (v2 and v3)
  [EXPORT_FILE, EXPORT_FILE_3].forEach(file => {
    const p = join(DATA_DIR, file);
    if (existsSync(p)) {
      const exportData = JSON.parse(readFileSync(p, 'utf-8'));
      (exportData.play_history || []).forEach((e: ExportEntry) => {
        const key = `${e.artist_names}|${e.track_name}`;
        if (!metadataLookup[key]) metadataLookup[key] = {};
        
        if (e.track_id && isSpotifyId(e.track_id)) {
          metadataLookup[key].track_id = e.track_id;
        }
        if (e.album_image) metadataLookup[key].album_image = e.album_image;
        if (e.popularity !== null) metadataLookup[key].popularity = e.popularity;
      });
    }
  });

  // 3. Load Importable History data (Mostly for images/popularity, skip hashes)
  const importablePath = join(DATA_DIR, IMPORTABLE_FILE);
  if (existsSync(importablePath)) {
    const importableData = JSON.parse(readFileSync(importablePath, 'utf-8'));
    (importableData.play_history || []).forEach((e: ExportEntry) => {
      const key = `${e.artist_names}|${e.track_name}`;
      if (!metadataLookup[key]) metadataLookup[key] = {};
      
      if (e.track_id && isSpotifyId(e.track_id)) {
        metadataLookup[key].track_id = e.track_id;
      }
      if (e.album_image) metadataLookup[key].album_image = e.album_image;
      if (e.popularity !== null) metadataLookup[key].popularity = e.popularity;
    });
  }

  // 4. Load API Cache (Highest priority)
  const cachePath = join(DATA_DIR, CACHE_FILE);
  if (existsSync(cachePath)) {
    console.log('Loading metadata from API cache...');
    const cacheData = JSON.parse(readFileSync(cachePath, 'utf-8'));
    Object.keys(cacheData).forEach(key => {
      if (!metadataLookup[key]) metadataLookup[key] = {};
      const c = cacheData[key];
      if (c.track_id && isSpotifyId(c.track_id)) {
        metadataLookup[key].track_id = c.track_id;
        metadataLookup[key].album_image = c.album_image;
        metadataLookup[key].popularity = c.popularity;
        metadataLookup[key].duration_ms_fixed = c.duration_ms;
      }
    });
  }

  console.log('Processing streaming history (Extreme De-noising)...');
  const rawEntries: { artist: string, track: string, endTime: string, msPlayed: number }[] = [];

  for (const fileName of HISTORY_FILES) {
    const filePath = join(DATA_DIR, fileName);
    if (!existsSync(filePath)) continue;
    const history: StreamingHistoryEntry[] = JSON.parse(readFileSync(filePath, 'utf-8'));
    for (const entry of history) {
      rawEntries.push({
        artist: entry.artistName,
        track: entry.trackName,
        endTime: entry.endTime,
        msPlayed: entry.msPlayed
      });
    }
  }

  // Sort by song then time for merging
  rawEntries.sort((a, b) => 
    (a.artist + a.track).localeCompare(b.artist + b.track) || 
    a.endTime.localeCompare(b.endTime)
  );

  const coalesced: { artist: string, track: string, endTime: string, msPlayed: number }[] = [];

  if (rawEntries.length > 0) {
    let current = { ...rawEntries[0] };

    for (let i = 1; i < rawEntries.length; i++) {
      const next = rawEntries[i];
      const timeDiff = new Date(next.endTime + 'Z').getTime() - new Date(current.endTime + 'Z').getTime();

      if (next.artist === current.artist && next.track === current.track && timeDiff < 10 * 60 * 1000) {
        // Merge: within 10 minutes gap
        current.msPlayed += next.msPlayed;
        current.endTime = next.endTime; // Use the latest endTime
      } else {
        // Different song or too far apart, push current and start new
        if (current.msPlayed >= 30000) { // Only keep if >= 30 seconds total
          coalesced.push(current);
        }
        current = { ...next };
      }
    }
    if (current.msPlayed >= 30000) {
      coalesced.push(current);
    }
  }

  const uniquePlays = new Map<string, ExportEntry>();
  for (const entry of coalesced) {
    const endTimestamp = new Date(entry.endTime + 'Z').getTime();
    const startTimestamp = endTimestamp - entry.msPlayed;
    const playedAtISO = new Date(startTimestamp).toISOString();

    const key = `${playedAtISO}|${entry.artist}|${entry.track}`;
    const trackKey = `${entry.artist}|${entry.track}`;

    durationMap[trackKey] = Math.max(durationMap[trackKey] || 0, entry.msPlayed);

    if (!uniquePlays.has(key)) {
      uniquePlays.set(key, {
        played_at: playedAtISO,
        track_id: '',
        track_name: entry.track,
        artist_names: entry.artist,
        album_image: null,
        popularity: null,
        duration_ms: entry.msPlayed
      });
    }
  }

  console.log('Finalizing enrichment...');

  const result: ExportEntry[] = Array.from(uniquePlays.values()).map(play => {
    const trackKey = `${play.artist_names}|${play.track_name}`;
    const metadata = metadataLookup[trackKey] || {};
    return {
      ...play,
      track_id: metadata.track_id || '',
      album_image: metadata.album_image || null,
      popularity: metadata.popularity ?? null,
      duration_ms: metadata.duration_ms_fixed || durationMap[trackKey] || null
    };
  });

  result.sort((a, b) => b.played_at.localeCompare(a.played_at));
  writeFileSync(join(DATA_DIR, OUTPUT_FILE), JSON.stringify(result, null, 2));

  // Partition results
  const resultsDirPath = join(DATA_DIR, RESULTS_DIR);
  if (!existsSync(resultsDirPath)) mkdirSync(resultsDirPath, { recursive: true });
  
  const resultChunkSize = Math.ceil(result.length / 10);
  for (let i = 0; i < 10; i++) {
    const chunk = result.slice(i * resultChunkSize, (i + 1) * resultChunkSize);
    if (chunk.length === 0) break;
    writeFileSync(join(resultsDirPath, `history_chunk_${i + 1}.json`), JSON.stringify(chunk, null, 2));
  }

  // Gap analysis
  const gaps = Array.from(new Set(
    result
      .filter(r => !isSpotifyId(r.track_id))
      .map(r => `${r.artist_names}|${r.track_name}`)
  )).map(key => {
    const [artist, track] = key.split('|');
    return { artist, track };
  });

  console.log(`Current gaps after strict filtering: ${gaps.length} tracks.`);
  
  if (gaps.length > 0) {
    const chunksDirPath = join(DATA_DIR, CHUNKS_DIR);
    if (!existsSync(chunksDirPath)) mkdirSync(chunksDirPath, { recursive: true });

    const chunkSize = Math.ceil(gaps.length / 10);
    for (let i = 0; i < 10; i++) {
      const chunk = gaps.slice(i * chunkSize, (i + 1) * chunkSize);
      if (chunk.length === 0) break;
      writeFileSync(join(chunksDirPath, `chunk_${i + 1}.json`), JSON.stringify(chunk, null, 2));
    }
    console.log(`Created 10 gap chunks in ${chunksDirPath}`);
  }

  console.log(`Success! Processed ${result.length} unique plays.`);
}

run().catch(console.error);
